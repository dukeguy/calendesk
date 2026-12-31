-- Run this in the Supabase SQL editor (Project > SQL Editor > New query) once
-- your Supabase project is created. It sets up the four core tables and
-- locks them down so only logged-in staff (authenticated users) can read/write.

create extension if not exists "pgcrypto";

create table if not exists staff (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  email text,
  phone text,
  pin text check (pin is null or pin ~ '^[0-9]{4}$'),
  user_id uuid references auth.users(id) on delete set null,
  -- admin: full access. staff/kiosk: calendar + customers only (see the RLS
  -- policies below) — kiosk additionally requires a PIN to confirm each
  -- save, enforced by the app and logged in kiosk_action_log. none: no
  -- access at all (temporarily disabled), enforced by the RLS policies.
  role text not null default 'staff' check (role in ('admin', 'staff', 'kiosk', 'none')),
  -- How many weeks their weekly schedule (staff_weekly_shifts) rotates
  -- over — 1 means the same every week — and the Sunday that counts as
  -- week 1 of the rotation.
  shift_cycle_weeks smallint not null default 1 check (shift_cycle_weeks between 1 and 4),
  shift_cycle_anchor date not null default '2024-01-07',
  -- Drag-to-reorder position, set on the Staff page — this is also the
  -- order staff appear in on the Calendar (Day view's columns left to
  -- right, Week view's rows top to bottom).
  position int not null default 0,
  created_at timestamptz not null default now()
);

create unique index if not exists staff_pin_unique on staff (pin) where pin is not null;
create unique index if not exists staff_user_id_unique on staff (user_id) where user_id is not null;

create table if not exists customers (
  id uuid primary key default gen_random_uuid(),
  first_name text not null,
  last_name text,
  email text,
  phone text,
  notes text,
  created_at timestamptz not null default now()
);

create table if not exists services (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  duration_minutes int not null default 30,
  price numeric(10, 2),
  position int not null default 0,
  category text check (
    category in (
      'Nails',
      'Toes',
      'Waxing',
      'Eyelash/brow Extensions/Tints/Lifts',
      'Cambridge'
    )
  ),
  created_at timestamptz not null default now()
);

create table if not exists appointments (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid references staff (id) on delete set null,
  customer_id uuid references customers (id) on delete set null,
  start_time timestamptz not null,
  end_time timestamptz not null,
  notes text,
  -- recurrence_id is shared by every occurrence of the same repeating
  -- series (null for a one-off appointment); recurrence_rule is a short
  -- human-readable label ("Weekly", "Every 2 weeks", "Monthly") for display.
  -- Each occurrence is its own row — there's no separate "template" row.
  recurrence_id uuid,
  recurrence_rule text,
  -- Set once the 24-hour reminder / post-visit thank-you email has gone
  -- out for this appointment, so the scheduled jobs that send them never
  -- send either one twice.
  reminder_sent_at timestamptz,
  thank_you_sent_at timestamptz,
  -- 'booked' unless cancelled or marked as a no-show — cancelling/no-show
  -- never deletes the row, so it stays in the customer's history.
  status text not null default 'booked' check (status in ('booked', 'cancelled', 'no_show')),
  created_at timestamptz not null default now()
);

create index if not exists appointments_recurrence_id_idx on appointments (recurrence_id);
create index if not exists appointments_status_idx on appointments (status);

-- An appointment can have one or more services booked on it, in a chosen
-- order (position) that's specific to that booking. The same service can
-- be booked more than once on one appointment (two coats of something, or
-- two people's worth of the same add-on), so it's position — always a
-- sequential 0, 1, 2... per appointment — that's unique per appointment,
-- not service_id.
create table if not exists appointment_services (
  appointment_id uuid not null references appointments (id) on delete cascade,
  service_id uuid not null references services (id) on delete cascade,
  position int not null default 0,
  primary key (appointment_id, position)
);

-- Row-level security: only authenticated (logged-in staff) users can
-- read or write. There is no public/anonymous access to any of this data.
-- Within that, access is further split by role (see the policies below):
-- admin has full access everywhere; staff/kiosk can use the calendar and
-- customers fully, but can't write to staff or services, and can't delete
-- a customer.

alter table staff enable row level security;
alter table customers enable row level security;
alter table services enable row level security;
alter table appointments enable row level security;
alter table appointment_services enable row level security;

-- A table-level GRANT is a separate thing from an RLS policy — RLS only
-- narrows down the rows an already-privileged role can touch, it doesn't
-- hand out the privilege to touch the table at all. These five tables
-- never had an explicit grant here, relying entirely on Supabase
-- auto-granting authenticated/anon privileges on new public-schema tables
-- by default. That default isn't guaranteed on every project (seen
-- first-hand on a freshly created one, which failed every query against
-- `staff` with "permission denied for table staff", Postgres error
-- 42501, despite its RLS policies being otherwise correct) — these
-- explicit grants make a fresh project behave the same regardless.
grant select, insert, update, delete on staff to authenticated;
grant select, insert, update, delete on customers to authenticated;
grant select, insert, update, delete on services to authenticated;
grant select, insert, update, delete on appointments to authenticated;
grant select, insert, update, delete on appointment_services to authenticated;

-- Security-definer helper so role checks don't hit RLS-recursion issues:
-- it runs as the function's owner, which (as the table's owner) bypasses
-- staff's own RLS, instead of re-applying the calling user's policies.
create or replace function is_current_user_admin()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from staff s where s.user_id = auth.uid() and s.role = 'admin'
  );
$$;

-- "none" is a deliberately-assigned role (set from the Staff page) for
-- temporarily shutting off someone's access without deleting their login or
-- staff record. staff/services stay readable regardless (see their own
-- policies below) — everything else checks this.
create or replace function is_current_user_blocked()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from staff s where s.user_id = auth.uid() and s.role = 'none'
  );
$$;

create policy "Authenticated read access" on staff
  for select using (auth.role() = 'authenticated');
create policy "Admin write access" on staff
  for insert with check (is_current_user_admin());
create policy "Admin update access" on staff
  for update using (is_current_user_admin()) with check (is_current_user_admin());
create policy "Admin delete access" on staff
  for delete using (is_current_user_admin());

-- Lets a staff member update their OWN row (e.g. to set their own PIN),
-- without giving them write access to anyone else's. A trigger below stops
-- this being used to self-promote to admin or re-point a login.
create policy "Self update access" on staff
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());

create or replace function staff_prevent_self_privilege_escalation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not is_current_user_admin() then
    if new.role is distinct from old.role then
      raise exception 'Only an admin can change a staff member''s role.';
    end if;
    if new.user_id is distinct from old.user_id then
      raise exception 'Only an admin can change which login a staff member is linked to.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists staff_prevent_self_privilege_escalation_trg on staff;
create trigger staff_prevent_self_privilege_escalation_trg
  before update on staff
  for each row
  execute function staff_prevent_self_privilege_escalation();

create policy "Authenticated read access" on services
  for select using (auth.role() = 'authenticated');
create policy "Admin write access" on services
  for insert with check (is_current_user_admin());
create policy "Admin update access" on services
  for update using (is_current_user_admin()) with check (is_current_user_admin());
create policy "Admin delete access" on services
  for delete using (is_current_user_admin());

create policy "Authenticated read access" on customers
  for select using (auth.role() = 'authenticated' and not is_current_user_blocked());
create policy "Authenticated insert access" on customers
  for insert with check (auth.role() = 'authenticated' and not is_current_user_blocked());
create policy "Authenticated update access" on customers
  for update
  using (auth.role() = 'authenticated' and not is_current_user_blocked())
  with check (auth.role() = 'authenticated' and not is_current_user_blocked());
create policy "Admin delete access" on customers
  for delete using (is_current_user_admin());

create policy "Authenticated full access" on appointments
  for all
  using (auth.role() = 'authenticated' and not is_current_user_blocked())
  with check (auth.role() = 'authenticated' and not is_current_user_blocked());

create policy "Authenticated full access" on appointment_services
  for all
  using (auth.role() = 'authenticated' and not is_current_user_blocked())
  with check (auth.role() = 'authenticated' and not is_current_user_blocked());

-- A record of every save a kiosk device makes (which staff member's PIN
-- confirmed it), so an admin can see who did what from a shared device.
create table if not exists kiosk_action_log (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid references staff (id) on delete set null,
  performed_by_user_id uuid references auth.users(id) on delete set null,
  action text not null,
  record_id uuid,
  details jsonb,
  created_at timestamptz not null default now()
);

alter table kiosk_action_log enable row level security;

create policy "Authenticated insert access" on kiosk_action_log
  for insert with check (auth.role() = 'authenticated' and not is_current_user_blocked());
create policy "Admin read access" on kiosk_action_log
  for select using (is_current_user_admin());

grant select, insert on kiosk_action_log to authenticated;

-- Staff shift scheduling: a recurring weekly schedule per staff member, plus
-- one-off date-range overrides ("add" extra working dates, or mark dates
-- "off"). Everyone can read (the Calendar's per-staff columns/rows need
-- this for every role); only admins can write. Kiosk logins aren't part of
-- this — only real staff/admin rows get a schedule.
create table if not exists staff_weekly_shifts (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references staff (id) on delete cascade,
  -- Which week of the staff member's rotation this row applies to (see
  -- staff.shift_cycle_weeks/shift_cycle_anchor below) — 0 for a plain
  -- weekly schedule, 0..shift_cycle_weeks-1 for a rotating one.
  cycle_week smallint not null default 0 check (cycle_week between 0 and 3),
  -- 0 = Sunday … 6 = Saturday. No row for a day means not working that day.
  day_of_week smallint not null check (day_of_week between 0 and 6),
  start_time time not null,
  end_time time not null,
  created_at timestamptz not null default now(),
  unique (staff_id, cycle_week, day_of_week)
);

create table if not exists staff_shift_overrides (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references staff (id) on delete cascade,
  start_date date not null,
  end_date date not null,
  -- add: working these dates with start_time/end_time (even a normally-off
  --      day). off: not working these dates at all (e.g. holiday/sick).
  type text not null check (type in ('add', 'off')),
  start_time time,
  end_time time,
  note text,
  created_at timestamptz not null default now(),
  check (end_date >= start_date),
  check (
    (type = 'add' and start_time is not null and end_time is not null)
    or
    (type = 'off' and start_time is null and end_time is null)
  )
);

alter table staff_weekly_shifts enable row level security;
alter table staff_shift_overrides enable row level security;

create policy "Authenticated read access" on staff_weekly_shifts
  for select using (auth.role() = 'authenticated' and not is_current_user_blocked());
create policy "Admin write access" on staff_weekly_shifts
  for insert with check (is_current_user_admin());
create policy "Admin update access" on staff_weekly_shifts
  for update using (is_current_user_admin()) with check (is_current_user_admin());
create policy "Admin delete access" on staff_weekly_shifts
  for delete using (is_current_user_admin());

create policy "Authenticated read access" on staff_shift_overrides
  for select using (auth.role() = 'authenticated' and not is_current_user_blocked());
create policy "Admin write access" on staff_shift_overrides
  for insert with check (is_current_user_admin());
create policy "Admin update access" on staff_shift_overrides
  for update using (is_current_user_admin()) with check (is_current_user_admin());
create policy "Admin delete access" on staff_shift_overrides
  for delete using (is_current_user_admin());

grant select, insert, update, delete on staff_weekly_shifts to authenticated;
grant select, insert, update, delete on staff_shift_overrides to authenticated;

-- Blocked time: a grey, non-bookable slot on the Calendar (lunch, admin
-- time, a staff member unavailable, etc), with a free-text label instead of
-- a customer/service booking. Optionally tied to a staff member (shows in
-- their column/row); left unassigned it shows in the "Unassigned" column,
-- same as an appointment with no staff member set. Same access pattern as
-- appointments — any logged-in, non-blocked staff member can manage one.
create table if not exists blocked_times (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid references staff (id) on delete cascade,
  start_time timestamptz not null,
  end_time timestamptz not null,
  label text,
  created_at timestamptz not null default now(),
  check (end_time > start_time)
);

alter table blocked_times enable row level security;

create policy "Authenticated full access" on blocked_times
  for all
  using (auth.role() = 'authenticated' and not is_current_user_blocked())
  with check (auth.role() = 'authenticated' and not is_current_user_blocked());

grant select, insert, update, delete on blocked_times to authenticated;

-- Beta-tester feedback: any logged-in (non-blocked) staff member can submit
-- a bug/idea/other note from inside the app; only admins can see or manage
-- the list (reviewed on the Admin page, with a status of open/fixed/won't fix).
create table if not exists feedback (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid references staff (id) on delete set null,
  message text not null,
  category text not null default 'other' check (category in ('bug', 'idea', 'other')),
  -- Which page they were on when they submitted it, captured automatically.
  page text,
  status text not null default 'open' check (status in ('open', 'fixed', 'wont_fix')),
  created_at timestamptz not null default now()
);

alter table feedback enable row level security;

create policy "Authenticated insert access" on feedback
  for insert with check (auth.role() = 'authenticated' and not is_current_user_blocked());
create policy "Admin read access" on feedback
  for select using (is_current_user_admin());
create policy "Admin update access" on feedback
  for update using (is_current_user_admin()) with check (is_current_user_admin());
create policy "Admin delete access" on feedback
  for delete using (is_current_user_admin());

grant select, insert, update, delete on feedback to authenticated;

-- A single site-wide announcement banner, set from the Admin page, shown as
-- a scrolling bar across the top of the app for every logged-in staff
-- member. A single row (id pinned to 1), not a list of banners — only ever
-- one thing showing at a time.
create table if not exists app_announcement (
  id int primary key default 1,
  message text not null default '',
  enabled boolean not null default false,
  severity text not null default 'info' check (severity in ('info', 'warning', 'urgent')),
  updated_at timestamptz not null default now(),
  check (id = 1)
);

insert into app_announcement (id) values (1) on conflict (id) do nothing;

alter table app_announcement enable row level security;

create policy "Authenticated read access" on app_announcement
  for select using (auth.role() = 'authenticated' and not is_current_user_blocked());
create policy "Admin update access" on app_announcement
  for update using (is_current_user_admin()) with check (is_current_user_admin());

grant select, update on app_announcement to authenticated;

-- Global on/off switches for each kind of customer email, set on the Admin
-- page. A single row (id pinned to 1), same pattern as app_announcement.
create table if not exists email_settings (
  id int primary key default 1,
  send_confirmation boolean not null default true,
  send_cancelled boolean not null default true,
  send_moved boolean not null default true,
  send_reminder boolean not null default true,
  send_thank_you boolean not null default true,
  send_no_show boolean not null default true,
  updated_at timestamptz not null default now(),
  check (id = 1)
);

insert into email_settings (id) values (1) on conflict (id) do nothing;

alter table email_settings enable row level security;

create policy "Authenticated read access" on email_settings
  for select using (auth.role() = 'authenticated' and not is_current_user_blocked());
create policy "Admin update access" on email_settings
  for update using (is_current_user_admin()) with check (is_current_user_admin());

grant select, update on email_settings to authenticated;

-- Helpful indexes for calendar queries
create index if not exists appointments_start_time_idx on appointments (start_time);
create index if not exists appointments_staff_id_idx on appointments (staff_id);
create index if not exists appointment_services_appointment_id_idx on appointment_services (appointment_id);
create index if not exists appointment_services_service_id_idx on appointment_services (service_id);
create index if not exists kiosk_action_log_created_at_idx on kiosk_action_log (created_at);
create index if not exists kiosk_action_log_staff_id_idx on kiosk_action_log (staff_id);
create index if not exists staff_weekly_shifts_staff_id_idx on staff_weekly_shifts (staff_id);
create index if not exists staff_shift_overrides_staff_id_idx on staff_shift_overrides (staff_id);
create index if not exists staff_shift_overrides_date_range_idx
  on staff_shift_overrides (start_date, end_date);
create index if not exists blocked_times_staff_id_idx on blocked_times (staff_id);
create index if not exists blocked_times_start_time_idx on blocked_times (start_time);
create index if not exists feedback_status_idx on feedback (status);
create index if not exists feedback_created_at_idx on feedback (created_at);
