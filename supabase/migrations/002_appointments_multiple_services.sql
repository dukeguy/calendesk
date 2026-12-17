-- Run this once in the Supabase SQL editor: lets one appointment have
-- several services instead of just one. Safe to run even with existing
-- appointments — it migrates each appointment's current single service into
-- the new join table before removing the old column.

create table if not exists appointment_services (
  appointment_id uuid not null references appointments (id) on delete cascade,
  service_id uuid not null references services (id) on delete cascade,
  primary key (appointment_id, service_id)
);

alter table appointment_services enable row level security;

drop policy if exists "Authenticated full access" on appointment_services;
create policy "Authenticated full access" on appointment_services
  for all using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');

grant all on appointment_services to anon, authenticated;

-- Carry over each appointment's existing single service, if any.
insert into appointment_services (appointment_id, service_id)
select id, service_id from appointments
where service_id is not null
on conflict do nothing;

-- The old single-service column is no longer used now that bookings live in
-- appointment_services.
alter table appointments drop column if exists service_id;

create index if not exists appointment_services_appointment_id_idx
  on appointment_services (appointment_id);
create index if not exists appointment_services_service_id_idx
  on appointment_services (service_id);
