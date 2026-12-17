-- Blocked time: a grey, non-bookable slot on the Calendar (lunch, admin
-- time, a staff member unavailable, etc), with a free-text label instead of
-- a customer/service booking. Optionally tied to a staff member (shows in
-- their column/row); left unassigned it shows in the "Unassigned" column,
-- same as an appointment with no staff member set.
--
-- Same access pattern as appointments: any logged-in, non-blocked staff
-- member can create/edit/delete one (it's calendar admin-work, not a
-- Services/Staff-style admin-only table).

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

create index if not exists blocked_times_staff_id_idx on blocked_times (staff_id);
create index if not exists blocked_times_start_time_idx on blocked_times (start_time);

grant select, insert, update, delete on blocked_times to authenticated;
