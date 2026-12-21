import { NextResponse } from "next/server";
import { getServiceSupabase, isAuthorizedCronRequest } from "@/lib/email/supabaseServiceClient";
import { sendZohoEmail } from "@/lib/email/zoho";
import { reminderEmail } from "@/lib/email/templates";

export const runtime = "nodejs";

type ReminderRow = {
  id: string;
  start_time: string;
  end_time: string;
  staff: { full_name: string } | null;
  customers: { first_name: string; last_name: string | null; email: string | null } | null;
  appointment_services: {
    position: number | null;
    services: { name: string } | null;
  }[];
};

// Scheduled by vercel.json to run periodically (see that file for the
// cadence). Sends a 24-hour-ahead reminder for every appointment that has
// just come within 24 hours of its start time and hasn't had one yet —
// whatever the actual cron cadence turns out to be (Vercel's free plan
// only guarantees once a day), reminder_sent_at makes this safe to call as
// often as you like without ever double-sending.
export async function GET(request: Request) {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const supabase = getServiceSupabase();
  const now = new Date();
  const cutoff = new Date(now.getTime() + 24 * 60 * 60 * 1000);

  const { data, error } = await supabase
    .from("appointments")
    .select(
      "id, start_time, end_time, staff:staff_id(full_name), customers:customer_id(first_name,last_name,email), appointment_services(position, services:service_id(name))"
    )
    .is("reminder_sent_at", null)
    .gt("start_time", now.toISOString())
    .lte("start_time", cutoff.toISOString());

  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }

  const rows = (data ?? []) as unknown as ReminderRow[];
  let sent = 0;
  const failures: string[] = [];

  for (const row of rows) {
    const email = row.customers?.email;
    if (!email) {
      // No email on file for this customer — mark it handled so it isn't
      // re-checked on every future run.
      await supabase
        .from("appointments")
        .update({ reminder_sent_at: new Date().toISOString() })
        .eq("id", row.id);
      continue;
    }

    const customerName =
      [row.customers?.first_name, row.customers?.last_name].filter(Boolean).join(" ") || "there";
    const serviceNames = [...(row.appointment_services ?? [])]
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
      .map((l) => l.services?.name)
      .filter((n): n is string => Boolean(n));

    const { subject, html } = reminderEmail({
      customerName,
      staffName: row.staff?.full_name ?? null,
      serviceNames,
      startTime: row.start_time,
      endTime: row.end_time,
    });

    try {
      await sendZohoEmail({ to: email, toName: customerName, subject, html });
      await supabase
        .from("appointments")
        .update({ reminder_sent_at: new Date().toISOString() })
        .eq("id", row.id);
      sent++;
    } catch (err) {
      failures.push(row.id);
      console.error("reminder email failed for appointment", row.id, err);
    }
  }

  return NextResponse.json({ ok: true, checked: rows.length, sent, failures });
}
