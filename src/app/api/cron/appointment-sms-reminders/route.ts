import { NextResponse } from "next/server";
import { getServiceSupabase, isAuthorizedCronRequest } from "@/lib/email/supabaseServiceClient";
import { sendSmsWorksMessage } from "@/lib/sms/smsWorks";
import { reminderSms } from "@/lib/sms/templates";

export const runtime = "nodejs";
// Same fix as the email cron routes: without this, Next can serve the
// Supabase client's internal fetch calls (the sms_settings check included)
// from its Data Cache instead of hitting the database on every cron run —
// so a setting flipped off on the Admin page would never actually take
// effect here.
export const dynamic = "force-dynamic";

type ReminderRow = {
  id: string;
  start_time: string;
  customers: { phone: string | null; contact_opt_out: boolean } | null;
  appointment_services: {
    position: number | null;
    services: { name: string } | null;
  }[];
};

// Scheduled by vercel.json, once a day — Vercel's Hobby plan rejects
// anything more frequent.
//
// Unlike the email reminder (which checks a 0h-24h window: "anything due
// soon that hasn't been emailed yet"), this checks a 24h-48h window:
// "anything that's genuinely about a day away." The SMS text says the
// appointment "is tomorrow" — a 0h-24h window can true that for something
// that's actually in 40 minutes (an appointment booked the day before,
// just a few hours ahead of its own slot, still falls inside a 0h-24h
// window on the very next run), which is both a wrong text and a useless
// "reminder". Requiring at least 24h of lead time means by the time an
// appointment is eligible at all, "tomorrow" is simply true.
//
// Caveat: since this runs at a fixed clock time (07:05 UTC) rather than
// being calendar-day-aware, an appointment starting before that time on
// its own day would, in theory, fall just outside the window and never
// get picked up at all. Not a real risk for this business — every
// appointment on record starts well after 07:05 London time — but worth
// knowing if opening hours ever change.
//
// Kept as its own cron job, its own settings toggle (sms_settings) and
// its own tracking column (sms_reminder_sent_at) rather than folding into
// the email reminders route, so switching email reminders on/off never
// affects whether the SMS goes out, and vice versa — a customer who's
// already had their email reminder but has no SMS yet (or the other way
// round) still gets picked up here independently.
export async function GET(request: Request) {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const supabase = getServiceSupabase();

  const settings = await supabase.from("sms_settings").select("send_reminder").eq("id", 1).maybeSingle();
  // Fail CLOSED, not open: only send when the row was read successfully
  // and it explicitly says true. The old check (`settings.data &&
  // settings.data.send_reminder === false`) only skipped on a confirmed
  // "false" — if the read ever errored or returned no row at all,
  // settings.data would be falsy, that whole condition would be false, and
  // the run fell straight through to texting everyone it found, regardless
  // of the actual switch. Sending reminders nobody asked for is worse than
  // skipping a day's batch, so any read failure now stops the run rather
  // than silently defaulting to "on".
  if (settings.error) {
    console.error("sms_settings read failed, skipping this run as a precaution:", settings.error.message);
    return NextResponse.json(
      { ok: false, error: settings.error.message, skipped: "settings read failed" },
      { status: 500 }
    );
  }
  if (!settings.data || settings.data.send_reminder !== true) {
    // Don't touch sms_reminder_sent_at here — if this gets switched back
    // on, appointments still inside the 24h window should still get a
    // text, not be treated as already handled.
    return NextResponse.json({ ok: true, skipped: "SMS reminders disabled" });
  }

  const now = new Date();
  const windowStart = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const windowEnd = new Date(now.getTime() + 48 * 60 * 60 * 1000);

  const { data, error } = await supabase
    .from("appointments")
    .select(
      "id, start_time, customers:customer_id(phone,contact_opt_out), appointment_services(position, services:service_id(name))"
    )
    .is("sms_reminder_sent_at", null)
    .eq("status", "booked")
    .gt("start_time", windowStart.toISOString())
    .lte("start_time", windowEnd.toISOString());

  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }

  const rows = (data ?? []) as unknown as ReminderRow[];
  let sent = 0;
  const failures: { id: string; error: string }[] = [];

  for (const row of rows) {
    const phone = row.customers?.phone;
    if (!phone || row.customers?.contact_opt_out) {
      // No phone on file, or this customer has asked not to be
      // contacted — either way, mark it handled so it isn't re-checked on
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

    try {
      await sendSmsWorksMessage({ to: phone, content });
      await supabase
        .from("appointments")
        .update({
          sms_reminder_sent_at: new Date().toISOString(),
          sms_reminder_failed_at: null,
          sms_reminder_failure_reason: null,
        })
        .eq("id", row.id);
      sent++;
    } catch (err) {
      // Never let a failed text block anything else — just record it.
      //
      // Important: this does NOT get "retried on the next run" the way the
      // old comment here used to claim. sms_reminder_sent_at is left null,
      // but this cron only ever looks at a rolling 24h-48h-ahead window, and
      // that window has moved past this appointment's start_time by the
      // very next day's run — so it simply drops out of eligibility and
      // never gets attempted again. Recording the failure here is what
      // makes that visible (see the "Failed SMS reminders" panel on the
      // Admin page) rather than it silently never going out.
      const message = err instanceof Error ? err.message : String(err);
      failures.push({ id: row.id, error: message });
      console.error("reminder SMS failed for appointment", row.id, message);
      await supabase
        .from("appointments")
        .update({
          sms_reminder_failed_at: new Date().toISOString(),
          sms_reminder_failure_reason: message,
        })
        .eq("id", row.id);
    }
  }

  return NextResponse.json({ ok: true, checked: rows.length, sent, failures });
}
