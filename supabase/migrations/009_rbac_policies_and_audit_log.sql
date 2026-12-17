-- Enforces the three access levels at the database level (not just in the
-- app's screens), and adds a log of kiosk actions so admins can see who did
-- what from a shared kiosk device.
--
-- admin  — full access to everything, as before.
-- staff  — normal calendar + customer use, but no access to Staff/Services
--          administration (enforced below: writes to those tables now
--          require role = 'admin').
-- kiosk  — same restriction as staff. The PIN-confirmation requirement for
--          kiosk saves is enforced in the app (every kiosk save must name a
--          staff member by PIN before it happens), and this migration adds
--          the table that records those confirmations.

-- A helper that avoids RLS recursion problems: it's security definer, so it
-- runs as the function's owner (which bypasses RLS on `staff` as the table
-- owner), rather than re-applying the calling user's own RLS policies.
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

-- staff: everyone can read (needed for the booking form's Staff list, and so
-- the app can look up its own role), but only admins can add, edit or
-- remove a staff member, or change anyone's role.
drop policy if exists "Authenticated full access" on staff;

create policy "Authenticated read access" on staff
  for select using (auth.role() = 'authenticated');

create policy "Admin write access" on staff
  for insert with check (is_current_user_admin());

create policy "Admin update access" on staff
  for update using (is_current_user_admin()) with check (is_current_user_admin());

create policy "Admin delete access" on staff
  for delete using (is_current_user_admin());

-- services: everyone can read (needed to book appointments), only admins can
-- add, edit, reorder or remove a service.
drop policy if exists "Authenticated full access" on services;

create policy "Authenticated read access" on services
  for select using (auth.role() = 'authenticated');

create policy "Admin write access" on services
  for insert with check (is_current_user_admin());

create policy "Admin update access" on services
  for update using (is_current_user_admin()) with check (is_current_user_admin());

create policy "Admin delete access" on services
  for delete using (is_current_user_admin());

-- customers: everyone (admin, staff, kiosk) can read, add and edit, but only
-- admins can delete a customer record.
drop policy if exists "Authenticated full access" on customers;

create policy "Authenticated read access" on customers
  for select using (auth.role() = 'authenticated');

create policy "Authenticated insert access" on customers
  for insert with check (auth.role() = 'authenticated');

create policy "Authenticated update access" on customers
  for update using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');

create policy "Admin delete access" on customers
  for delete using (is_current_user_admin());

-- appointments / appointment_services are unchanged: every logged-in role
-- gets normal full calendar use (view, add, edit, delete any booking).

-- A record of every save a kiosk device makes, so an admin can see who (by
-- PIN) did what. Nothing in the app lets this be edited or deleted after
-- the fact — it's write-once from the app's point of view.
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

-- Any logged-in device can write a log entry (that's how kiosks record their
-- own actions), but only admins can read the log back, and nobody can
-- change or remove an entry through the app.
create policy "Authenticated insert access" on kiosk_action_log
  for insert with check (auth.role() = 'authenticated');

create policy "Admin read access" on kiosk_action_log
  for select using (is_current_user_admin());

create index if not exists kiosk_action_log_created_at_idx on kiosk_action_log (created_at);
create index if not exists kiosk_action_log_staff_id_idx on kiosk_action_log (staff_id);

grant select, insert on kiosk_action_log to authenticated;
