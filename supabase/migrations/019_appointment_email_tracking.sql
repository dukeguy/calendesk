-- Tracks whether the 24-hour reminder and post-visit thank-you emails have
-- already gone out for an appointment, so the scheduled jobs that send them
-- (src/app/api/cron/appointment-reminders and appointment-thank-you) never
-- send either one twice, however often — or rarely — the job actually runs.
--
-- The other three customer emails (booking confirmation, cancellation,
-- reschedule) are sent directly by the Calendar page the moment staff
-- create/cancel/move an appointment, so they don't need a tracking column
-- here — there's no repeat schedule to guard against.

alter table appointments
  add column if not exists reminder_sent_at timestamptz,
  add column if not exists thank_you_sent_at timestamptz;
