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
  -- save, enforced by the app and logged in kiosk_action_log.
  role text not null default 'staff' check (role in ('admin', 'staff', 'kiosk')),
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
  created_at timestamptz not null default now()
);

-- An appointment can have one or more services booked on it, in a chosen
-- order (position) that's specific to that booking.
create table if not exists appointment_services (
  appointment_id uuid not null references appointments (id) on delete cascade,
  service_id uuid not null references services (id) on delete cascade,
  position int not null default 0,
  primary key (appointment_id, service_id)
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
  for select using (auth.role() = 'authenticated');
create policy "Authenticated insert access" on customers
  for insert with check (auth.role() = 'authenticated');
create policy "Authenticated update access" on customers
  for update using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');
create policy "Admin delete access" on customers
  for delete using (is_current_user_admin());

create policy "Authenticated full access" on appointments
  for all using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');

create policy "Authenticated full access" on appointment_services
  for all using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');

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
  for insert with check (auth.role() = 'authenticated');
create policy "Admin read access" on kiosk_action_log
  for select using (is_current_user_admin());

grant select, insert on kiosk_action_log to authenticated;

-- Helpful indexes for calendar queries
create index if not exists appointments_start_time_idx on appointments (start_time);
create index if not exists appointments_staff_id_idx on appointments (staff_id);
create index if not exists appointment_services_appointment_id_idx on appointment_services (appointment_id);
create index if not exists appointment_services_service_id_idx on appointment_services (service_id);
create index if not exists kiosk_action_log_created_at_idx on kiosk_action_log (created_at);
create index if not exists kiosk_action_log_staff_id_idx on kiosk_action_log (staff_id);
