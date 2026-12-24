-- Tracks whether the 24-hour SMS reminder has already gone out for an
-- appointment, mirroring reminder_sent_at (the equivalent email tracking
-- column, from migration 019) but kept as its own column so switching the
-- email and SMS reminders on/off independently never affects whether the
-- other one sends or re-sends.
alter table appointments
  add column if not exists sms_reminder_sent_at timestamptz;

-- Global on/off switch for the SMS reminder, set on the Admin page. Same
-- singleton-row pattern as email_settings (id pinned to 1), but with just
-- one switch — there's only one kind of SMS CalenDesk sends (the 24-hour
-- reminder), so this deliberately doesn't mirror every column of
-- email_settings. Checked by the cron job
-- (src/app/api/cron/appointment-sms-reminders) before sending anything.
create table if not exists sms_settings (
  id int primary key default 1,
  send_reminder boolean not null default true,
  updated_at timestamptz not null default now(),
  check (id = 1)
);

insert into sms_settings (id) values (1) on conflict (id) do nothing;

alter table sms_settings enable row level security;

-- Any logged-in, non-blocked staff member can read this — the Admin page
-- needs to load it, and conceivably something else could want to check it
-- later.
create policy "Authenticated read access" on sms_settings
  for select using (auth.role() = 'authenticated' and not is_current_user_blocked());

-- Only admins can change it.
create policy "Admin update access" on sms_settings
  for update using (is_current_user_admin()) with check (is_current_user_admin());

grant select, update on sms_settings to authenticated;
