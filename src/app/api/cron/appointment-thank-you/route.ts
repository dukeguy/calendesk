import { NextResponse } from "next/server";
import { getServiceSupabase, isAuthorizedCronRequest } from "@/lib/email/supabaseServiceClient";
import { sendZohoEmail } from "@/lib/email/zoho";
import { thankYouEmail } from "@/lib/email/templates";

export const runtime = "nodejs";
// Without this, Next can serve the Supabase client's internal fetch calls
// (the email_settings check included) from its Data Cache instead of
// hitting the database on every cron run — so a setting flipped off on the
// Admin page would never actually take effect here. force-dynamic turns
// that caching off for this route entirely.
export const dynamic = "force-dynamic";

type ThankYouRow = {
  id: string;
  start_time: string;
  end_time: string;
  staff: { full_name: string } | null;
  customers: {
    first_name: string;
    last_name: string | null;
    email: string | null;
    contact_opt_out: boolean;
  } | null;
  appointment_services: {
    position: number | null;
    services: { name: string } | null;
  }[];
};

// Scheduled by vercel.json to run once a day (Vercel's Hobby plan rejects
// anything more frequent). Sends a thank-you once an appointment finished
// at least 2 hours ago (so it lands after the customer's got home, not
// mid-visit) and hasn't had one yet — in practice that means it goes out
// sometime the same day or the day after the visit, not exactly 2 hours
// later. The 14-day lower bound is just a safety net so a gap in cron runs
// can never suddenly thank-you-email a backlog of very old appointments.
export async function GET(request: Request) {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const supabase = getServiceSupabase();

  // Switched off on the Admin page — skip the whole run. Deliberately
  // doesn't touch thank_you_sent_at, so switching this back on later still
  // catches any appointment within the 14-day window above.
  const settings = await supabase
    .from("email_settings")
    .select("send_thank_you")
    .eq("id", 1)
    .maybeSingle();
  // Fail CLOSED, not open: only send when the row was read successfully
  // and it explicitly says true — see the matching comment in
  // appointment-sms-reminders/route.ts for why the old "only skip on a
  // confirmed false" check could fall through to sending on a read error.
  if (settings.error) {
    console.error("email_settings read failed, skipping this run as a precaution:", settings.error.message);
    return NextResponse.json(
      { ok: false, error: settings.error.message, skipped: "settings read failed" },
      { status: 500 }
    );
  }
  if (!settings.data || settings.data.send_thank_you !== true) {
    return NextResponse.json({ ok: true, skipped: "thank-you emails disabled" });
  }

  const now = new Date();
  const dueBy = new Date(now.getTime() - 2 * 60 * 60 * 1000);
  const earliestConsidered = new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000);

  const { data, error } = await supabase
    .from("appointments")
    .select(
      "id, start_time, end_time, staff:staff_id(full_name), customers:customer_id(first_name,last_name,email,contact_opt_out), appointment_services(position, services:service_id(name))"
    )
    .is("thank_you_sent_at", null)
    .eq("status", "booked")
    .lte("end_time", dueBy.toISOString())
    .gt("end_time", earliestConsidered.toISOString());

  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }

  const rows = (data ?? []) as unknown as ThankYouRow[];
  let sent = 0;
  const failures: string[] = [];

  for (const row of rows) {
    const email = row.customers?.email;
    if (!email || row.customers?.contact_opt_out) {
      // No email on file, or this customer has asked not to be contacted.
      await supabase
        .from("appointments")
        .update({ thank_you_sent_at: new Date().toISOString() })
        .eq("id", row.id);
      continue;
    }

    const customerName =
      [row.customers?.first_name, row.customers?.last_name].filter(Boolean).join(" ") || "there";
    const serviceNames = [...(row.appointment_services ?? [])]
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
      .map((l) => l.services?.name)
      .filter((n): n is string => Boolean(n));

    const { subject, html } = thankYouEmail({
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
        .update({ thank_you_sent_at: new Date().toISOString() })
        .eq("id", row.id);
      sent++;
    } catch (err) {
      failures.push(row.id);
      console.error("thank-you email failed for appointment", row.id, err);
    }
  }

  return NextResponse.json({ ok: true, checked: rows.length, sent, failures });
}
