-- Lets an appointment be one occurrence of a repeating series.
--
-- recurrence_id is shared by every occurrence of the same series (null for
-- a one-off appointment) — it has no foreign key of its own, it's just a
-- grouping value generated client-side when a repeating booking is first
-- saved. recurrence_rule is a short human-readable label (e.g. "Weekly",
-- "Every 2 weeks", "Monthly") shown when viewing/editing one occurrence, so
-- staff can see it's part of a series without having to look the others up.
--
-- Each occurrence is its own normal row in `appointments` (and has its own
-- `appointment_services` rows) — there's no single "template" row. Editing
-- one occurrence only ever changes that row. Deleting offers a choice
-- (handled in the app): delete just this row, or every row sharing its
-- recurrence_id.

alter table appointments add column if not exists recurrence_id uuid;
alter table appointments add column if not exists recurrence_rule text;

create index if not exists appointments_recurrence_id_idx on appointments (recurrence_id);
