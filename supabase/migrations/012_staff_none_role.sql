-- Adds a fourth role, "none": a way to temporarily switch off someone's
-- access (e.g. while they're away, or under review) without deleting their
-- login or staff record, and without losing their PIN/shift history. Set it
-- from the Access level dropdown on the Staff page.
--
-- "none" still shows up in the Staff/Services directory (that's harmless —
-- it's not customer data, and the app needs it to detect someone's own role
-- in the first place), but is blocked from everything else: viewing or
-- changing the calendar, customers, and shift schedules. The existing
-- self-update rules already stop a non-admin from changing their OWN role,
-- so someone set to "none" cannot switch themselves back on.

alter table staff drop constraint if exists staff_role_check;
alter table staff add constraint staff_role_check
  check (role in ('admin', 'staff', 'kiosk', 'none'));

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

-- customers: same read/add/edit rule as before, now also closed to "none".
drop policy if exists "Authenticated read access" on customers;
drop policy if exists "Authenticated insert access" on customers;
drop policy if exists "Authenticated update access" on customers;

create policy "Authenticated read access" on customers
  for select using (auth.role() = 'authenticated' and not is_current_user_blocked());
create policy "Authenticated insert access" on customers
  for insert with check (auth.role() = 'authenticated' and not is_current_user_blocked());
create policy "Authenticated update access" on customers
  for update
  using (auth.role() = 'authenticated' and not is_current_user_blocked())
  with check (auth.role() = 'authenticated' and not is_current_user_blocked());

-- appointments / appointment_services: same normal-calendar-use rule as
-- before, now also closed to "none".
drop policy if exists "Authenticated full access" on appointments;
create policy "Authenticated full access" on appointments
  for all
  using (auth.role() = 'authenticated' and not is_current_user_blocked())
  with check (auth.role() = 'authenticated' and not is_current_user_blocked());

drop policy if exists "Authenticated full access" on appointment_services;
create policy "Authenticated full access" on appointment_services
  for all
  using (auth.role() = 'authenticated' and not is_current_user_blocked())
  with check (auth.role() = 'authenticated' and not is_current_user_blocked());

-- Shift schedules: same read rule as before, now also closed to "none".
drop policy if exists "Authenticated read access" on staff_weekly_shifts;
create policy "Authenticated read access" on staff_weekly_shifts
  for select using (auth.role() = 'authenticated' and not is_current_user_blocked());

drop policy if exists "Authenticated read access" on staff_shift_overrides;
create policy "Authenticated read access" on staff_shift_overrides
  for select using (auth.role() = 'authenticated' and not is_current_user_blocked());

-- Kiosk action log: unchanged in practice ("none" shouldn't be using a
-- kiosk anyway), kept consistent with the rest.
drop policy if exists "Authenticated insert access" on kiosk_action_log;
create policy "Authenticated insert access" on kiosk_action_log
  for insert with check (auth.role() = 'authenticated' and not is_current_user_blocked());

-- staff and services stay readable by everyone signed in, "none" included —
-- that's just the directory (names/roles), not business data, and the app
-- needs to read someone's OWN staff row to know their role is "none" in the
-- first place.
