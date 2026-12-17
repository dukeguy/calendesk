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

alter table staff enable row level security;
alter table customers enable row level security;
alter table services enable row level security;
alter table appointments enable row level security;
alter table appointment_services enable row level security;

create policy "Authenticated full access" on staff
  for all using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');

create policy "Authenticated full access" on customers
  for all using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');

create policy "Authenticated full access" on services
  for all using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');

create policy "Authenticated full access" on appointments
  for all using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');

create policy "Authenticated full access" on appointment_services
  for all using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');

-- Helpful indexes for calendar queries
create index if not exists appointments_start_time_idx on appointments (start_time);
create index if not exists appointments_staff_id_idx on appointments (staff_id);
create index if not exists appointment_services_appointment_id_idx on appointment_services (appointment_id);
create index if not exists appointment_services_service_id_idx on appointment_services (service_id);
