-- Global on/off switches for each kind of customer email, set on the Admin
-- page. A single row (id pinned to 1), same pattern as app_announcement.
-- Every email sender checks this first: the Calendar page checks it
-- before the automatic confirmation email and before the "email the
-- customer?" prompts on cancel/move (so staff aren't asked about a type
-- of email that's switched off), and the two cron routes check it before
-- sending a reminder or thank-you.

create table if not exists email_settings (
  id int primary key default 1,
  send_confirmation boolean not null default true,
  send_cancelled boolean not null default true,
  send_moved boolean not null default true,
  send_reminder boolean not null default true,
  send_thank_you boolean not null default true,
  updated_at timestamptz not null default now(),
  check (id = 1)
);

insert into email_settings (id) values (1) on conflict (id) do nothing;

alter table email_settings enable row level security;

-- Any logged-in, non-blocked staff member can read these — the Calendar
-- page needs to check them before sending.
create policy "Authenticated read access" on email_settings
  for select using (auth.role() = 'authenticated' and not is_current_user_blocked());

-- Only admins can change them.
create policy "Admin update access" on email_settings
  for update using (is_current_user_admin()) with check (is_current_user_admin());

grant select, update on email_settings to authenticated;
