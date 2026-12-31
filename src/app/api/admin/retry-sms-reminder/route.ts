import { NextResponse } from "next/server";
import { requireStaffSession } from "@/lib/email/requireStaffSession";
import { getServiceSupabase } from "@/lib/email/supabaseServiceClient";
import { sendSmsWorksMessage } from "@/lib/sms/smsWorks";
import { reminderSms } from "@/lib/sms/templates";

export const runtime = "nodejs";

type Body = { appointmentId: string };

type Row = {
  id: string;
  start_time: string;
  status: string;
  sms_reminder_sent_at: string | null;
  customers: { phone: string | null; contact_opt_out: boolean } | null;
  appointment_services: {
    position: number | null;
    services: { name: string } | null;
  }[];
};

/** Manually (re-)sends the 24-hour reminder SMS for one appointment, from
 * the Admin page's "Failed SMS reminders" panel. Needed because the
 * scheduled cron (src/app/api/cron/appointment-sms-reminders) only ever
 * looks at a rolling 24h-48h-ahead window — once an appointment falls out
 * of that window (which happens by the very next day), a failed send is
 * never retried automatically. This route bypasses that window entirely
 * and just sends it now, on demand. Uses the service-role client (like the
 * cron job) rather than the signed-in staff member's own session, since
 * sending SMS needs no particular row-level access beyond "is a
 * signed-in staff member", which requireStaffSession already confirms. */
export async function POST(request: Request) {
  const user = await requireStaffSession(request);
  if (!user) {
    return NextResponse.json({ ok: false, error: "Not signed in." }, { status: 401 });
  }

  let body: Body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid request body." }, { status: 400 });
  }

  if (!body.appointmentId) {
    return NextResponse.json({ ok: false, error: "Missing appointmentId." }, { status: 400 });
  }

  const supabase = getServiceSupabase();

  const { data, error } = await supabase
    .from("appointments")
    .select(
      "id, start_time, status, sms_reminder_sent_at, customers:customer_id(phone,contact_opt_out), appointment_services(position, services:service_id(name))"
    )
    .eq("id", body.appointmentId)
    .maybeSingle();

  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }
  if (!data) {
    return NextResponse.json({ ok: false, error: "Appointment not found." }, { status: 404 });
  }

  const row = data as unknown as Row;

  if (row.status !== "booked") {
    return NextResponse.json(
      { ok: false, error: `Appointment is "${row.status}", not booked — not sending.` },
      { status: 409 }
    );
  }
  if (row.sms_reminder_sent_at) {
    return NextResponse.json(
      { ok: false, error: "A reminder for this appointment has already been sent." },
      { status: 409 }
    );
  }

  const phone = row.customers?.phone;
  if (!phone) {
    return NextResponse.json({ ok: false, error: "No phone number on file." }, { status: 422 });
  }
  if (row.customers?.contact_opt_out) {
    return NextResponse.json(
      { ok: false, error: "This customer has opted out of text contact." },
      { status: 422 }
    );
  }

  const serviceNames = [...(row.appointment_services ?? [])]
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
    .map((link) => link.services?.name)
    .filter((name): name is string => Boolean(name));

  const content = reminderSms({ serviceNames, startTime: row.start_time });

  try {
    await sendSmsWorksMessage({ to: phone, content });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await supabase
      .from("appointments")
      .update({ sms_reminder_failed_at: new Date().toISOString(), sms_reminder_failure_reason: message })
      .eq("id", row.id);
    return NextResponse.json({ ok: false, error: message }, { status: 502 });
  }

  await supabase
    .from("appointments")
    .update({
      sms_reminder_sent_at: new Date().toISOString(),
      sms_reminder_failed_at: null,
      sms_reminder_failure_reason: null,
    })
    .eq("id", row.id);

  return NextResponse.json({ ok: true });
}
