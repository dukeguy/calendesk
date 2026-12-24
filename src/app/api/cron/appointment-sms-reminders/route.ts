import { NextResponse } from "next/server";
import { getServiceSupabase, isAuthorizedCronRequest } from "@/lib/email/supabaseServiceClient";
import { scheduleSmsWorksMessage, sendSmsWorksMessage } from "@/lib/sms/smsWorks";
import { reminderSms } from "@/lib/sms/templates";

export const runtime = "nodejs";

type ReminderRow = {
  id: string;
  start_time: string;
  customers: { phone: string | null } | null;
  appointment_services: {
    position: number | null;
    services: { name: string } | null;
  }[];
};

const LOOKAHEAD_DAYS = 7;
const REMINDER_LEAD_HOURS = 24;
// If the ideal "24h before" send time is this close to now (or already
// past), there's no point scheduling it for later — just send it
// straight away instead of asking SMS Works to schedule something for
// the past (or a few seconds from now).
const IMMEDIATE_THRESHOLD_MINUTES = 5;

// Scheduled by vercel.json, once a day (Vercel's Hobby plan rejects
// anything more frequent). Rather than only looking 24h ahead and sending
// straight away like the email reminders route does, this looks
// LOOKAHEAD_DAYS ahead and asks SMS Works to schedule each text for
// exactly 24 hours before its appointment (its own /message/schedule
// endpoint) — so the actual send time is precise regardless of what time
// of day this cron happens to run. An appointment that's already less
// than 24h + a few minutes away by the time this runs (e.g. booked same
// day) has nothing to schedule ahead of, so it just gets sent
// immediately instead.
//
// Known limitation: once a text is scheduled with SMS Works, cancelling
// or moving the appointment afterwards doesn't un-schedule it — it'll
// still go out at the originally scheduled time. Flagged as a follow-up
// rather than built now, since it'd mean wiring into the cancel/move
// flows on the Calendar page too.
//
// Kept as its own cron job, its own settings toggle (sms_settings) and
// its own tracking column (sms_reminder_sent_at) rather than folding into
// the email reminders route, so switching email reminders on/off never
// affects whether the SMS goes out, and vice versa.
export async function GET(request: Request) {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const supabase = getServiceSupabase();

  const settings = await supabase.from("sms_settings").select("send_reminder").eq("id", 1).maybeSingle();
  if (settings.data && settings.data.send_reminder === false) {
    // Don't touch sms_reminder_sent_at here — if this gets switched back
    // on, appointments still unhandled should still get a text, not be
    // treated as already done.
    return NextResponse.json({ ok: true, skipped: "SMS reminders disabled" });
  }

  const now = new Date();
  const cutoff = new Date(now.getTime() + LOOKAHEAD_DAYS * 24 * 60 * 60 * 1000);

  const { data, error } = await supabase
    .from("appointments")
    .select(
      "id, start_time, customers:customer_id(phone), appointment_services(position, services:service_id(name))"
    )
    .is("sms_reminder_sent_at", null)
    .eq("status", "booked")
    .gt("start_time", now.toISOString())
    .lte("start_time", cutoff.toISOString());

  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }

  const rows = (data ?? []) as unknown as ReminderRow[];
  let sent = 0;
  let scheduled = 0;
  const failures: { id: string; error: string }[] = [];

  for (const row of rows) {
    const phone = row.customers?.phone;
    if (!phone) {
      // No phone on file — mark it handled so it isn't re-checked on
      // every future run, same approach as the email job for a customer
      // with no address.
      await supabase
        .from("appointments")
        .update({ sms_reminder_sent_at: new Date().toISOString() })
        .eq("id", row.id);
      continue;
    }

    const serviceNames = [...(row.appointment_services ?? [])]
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
      .map((link) => link.services?.name)
      .filter((name): name is string => Boolean(name));

    const content = reminderSms({ serviceNames, startTime: row.start_time });
    const idealSendAt = new Date(new Date(row.start_time).getTime() - REMINDER_LEAD_HOURS * 60 * 60 * 1000);
    const minutesUntilIdealSend = (idealSendAt.getTime() - now.getTime()) / (60 * 1000);

    try {
      if (minutesUntilIdealSend > IMMEDIATE_THRESHOLD_MINUTES) {
        await scheduleSmsWorksMessage({ to: phone, content, sendAt: idealSendAt });
        scheduled++;
      } else {
        await sendSmsWorksMessage({ to: phone, content });
        sent++;
      }
      await supabase
        .from("appointments")
        .update({ sms_reminder_sent_at: new Date().toISOString() })
        .eq("id", row.id);
    } catch (err) {
      // Never let a failed text block anything else — just record it and
      // leave sms_reminder_sent_at null so it's retried on the next run.
      const message = err instanceof Error ? err.message : String(err);
      failures.push({ id: row.id, error: message });
      console.error("reminder SMS failed for appointment", row.id, message);
    }
  }

  return NextResponse.json({ ok: true, checked: rows.length, sent, scheduled, failures });
}
