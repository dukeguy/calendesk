-- Tracks SMS reminder send failures so they're visible somewhere other
-- than a single day's ephemeral cron response.
--
-- Important: the reminder cron only ever looks at a rolling 24h-48h-ahead
-- window (see src/app/api/cron/appointment-sms-reminders/route.ts). Once an
-- appointment's start_time falls out of that window — which happens by the
-- very next day's run — it's never picked up again. So a failed send (e.g.
-- SMS Works credits ran out) is NOT automatically retried the next day; it
-- silently never goes out unless someone notices and retries it by hand.
-- These columns, plus the Admin page's "Failed SMS reminders" panel, are
-- what make that noticeable and fixable.
alter table appointments
  add column if not exists sms_reminder_failed_at timestamptz,
  add column if not exists sms_reminder_failure_reason text;
