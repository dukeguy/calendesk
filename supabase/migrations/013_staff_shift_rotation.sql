-- Lets a staff member's weekly schedule rotate over more than one week
-- (fortnightly, every 3 weeks, or every 4 weeks) instead of always being
-- the same every week.
--
-- staff.shift_cycle_weeks says how many weeks the rotation covers (1 = the
-- same every week, same as before this migration). staff.shift_cycle_anchor
-- is the Sunday that counts as "week 1" of the rotation — sets where the
-- cycle is anchored so "week 1"/"week 2" means something concrete, not just
-- relative. staff_weekly_shifts.cycle_week (0-based) says which week of the
-- rotation each row applies to.

alter table staff add column if not exists shift_cycle_weeks smallint not null default 1
  check (shift_cycle_weeks between 1 and 4);
-- 2024-01-07 is an arbitrary-but-fixed Sunday used only as a default
-- starting point for existing staff rows (all of whom start out at
-- shift_cycle_weeks = 1, where the anchor doesn't actually matter).
alter table staff add column if not exists shift_cycle_anchor date not null default '2024-01-07';

alter table staff_weekly_shifts add column if not exists cycle_week smallint not null default 0
  check (cycle_week between 0 and 3);

alter table staff_weekly_shifts drop constraint if exists staff_weekly_shifts_staff_id_day_of_week_key;
alter table staff_weekly_shifts add constraint staff_weekly_shifts_staff_id_cycle_week_day_of_week_key
  unique (staff_id, cycle_week, day_of_week);
