-- Lets staff mark a flagged appointment on the Issues page as "acknowledged"
-- — we know about this clash and we're fine with it — rather than having it
-- show up every time. One row per appointment; the Issues page itself
-- recomputes the mismatch reason fresh each load, so this table only needs
-- to record that someone has signed off on it, not why it was flagged.
--
-- Deleting the row (rather than a status column) is how an issue goes back
-- to being "live" — simplest mechanism, and there's no history worth
-- keeping once someone decides a past acknowledgement no longer applies.
create table if not exists issue_acknowledgements (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null references appointments (id) on delete cascade,
  acknowledged_at timestamptz not null default now(),
  acknowledged_by_staff_id uuid references staff (id) on delete set null,
  unique (appointment_id)
);

alter table issue_acknowledgements enable row level security;

-- Same access level as appointments/waitlist_entries — any signed-in,
-- non-blocked staff member can acknowledge/unacknowledge; nothing here
-- needs admin-only gating.
create policy "Authenticated full access" on issue_acknowledgements
  for all
  using (auth.role() = 'authenticated' and not is_current_user_blocked())
  with check (auth.role() = 'authenticated' and not is_current_user_blocked());

create index if not exists issue_acknowledgements_appointment_id_idx
  on issue_acknowledgements (appointment_id);

grant select, insert, update, delete on issue_acknowledgements to authenticated;
