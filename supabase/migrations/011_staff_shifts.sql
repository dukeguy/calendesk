-- Staff shift scheduling: a recurring weekly schedule per staff member, plus
-- one-off date-range overrides ("add" an extra working range, or mark a
-- range "off"). Used to show who's on shift on the Calendar page, and
-- managed from the new /shifts admin page.
--
-- Kiosk logins have no personal schedule and are not part of this — the
-- /shifts page and its tables are only ever about admin/staff staff rows.
--
-- Everyone signed in can READ shifts (the Calendar needs this to show
-- per-staff columns/rows for every role), but only admins can set or change
-- them, same pattern as Staff/Services.

create table if not exists staff_weekly_shifts (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references staff (id) on delete cascade,
  -- 0 = Sunday … 6 = Saturday. One row per staff member per weekday they
  -- work; no row for a day means they don't normally work that day.
  day_of_week smallint not null check (day_of_week between 0 and 6),
  start_time time not null,
  end_time time not null,
  created_at timestamptz not null default now(),
  unique (staff_id, day_of_week)
);

create table if not exists staff_shift_overrides (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references staff (id) on delete cascade,
  start_date date not null,
  end_date date not null,
  -- add: working these dates with start_time/end_time, overriding whatever
  --      the weekly schedule says (including turning on a normally-off day).
  -- off: NOT working these dates at all, overriding the weekly schedule
  --      (e.g. holiday/sick leave) — start_time/end_time stay null.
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
  for select using (auth.role() = 'authenticated');

create policy "Admin write access" on staff_weekly_shifts
  for insert with check (is_current_user_admin());

create policy "Admin update access" on staff_weekly_shifts
  for update using (is_current_user_admin()) with check (is_current_user_admin());

create policy "Admin delete access" on staff_weekly_shifts
  for delete using (is_current_user_admin());

create policy "Authenticated read access" on staff_shift_overrides
  for select using (auth.role() = 'authenticated');

create policy "Admin write access" on staff_shift_overrides
  for insert with check (is_current_user_admin());

create policy "Admin update access" on staff_shift_overrides
  for update using (is_current_user_admin()) with check (is_current_user_admin());

create policy "Admin delete access" on staff_shift_overrides
  for delete using (is_current_user_admin());

create index if not exists staff_weekly_shifts_staff_id_idx on staff_weekly_shifts (staff_id);
create index if not exists staff_shift_overrides_staff_id_idx on staff_shift_overrides (staff_id);
create index if not exists staff_shift_overrides_date_range_idx
  on staff_shift_overrides (start_date, end_date);

grant select, insert, update, delete on staff_weekly_shifts to authenticated;
grant select, insert, update, delete on staff_shift_overrides to authenticated;
