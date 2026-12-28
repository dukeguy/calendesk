-- Stage 1 of the waitlist feature: just a plain record of "this customer
-- wants in if a slot opens up", that staff add and work through by hand.
-- No automatic matching or notifying yet (deliberately — see the app's
-- notes on this feature) — this is the simple, inert version first.
--
-- earliest_date/latest_date together describe the window the customer is
-- waiting for: a single specific day (earliest = latest), "any day this
-- week" (earliest = today, latest = that Friday), or "whenever, next
-- available" (latest left null — no end to the search). staff_id is an
-- optional preferred staff member, left null if they don't mind who sees
-- them. Exactly what they want (which service(s), a time-of-day
-- preference, anything else) goes in notes as free text rather than a
-- structured link to services — staff are contacting them by hand either
-- way, so there's no booking logic that needs it to be structured yet.
create table if not exists waitlist_entries (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references customers (id) on delete cascade,
  earliest_date date not null default current_date,
  latest_date date,
  staff_id uuid references staff (id) on delete set null,
  notes text,
  status text not null default 'waiting' check (status in ('waiting', 'booked', 'cancelled')),
  created_at timestamptz not null default now(),
  created_by_staff_id uuid references staff (id) on delete set null,
  resolved_at timestamptz,
  resolved_by_staff_id uuid references staff (id) on delete set null,
  constraint waitlist_entries_date_range check (latest_date is null or latest_date >= earliest_date)
);

alter table waitlist_entries enable row level security;

-- Same access level as appointments/customers — any signed-in, non-blocked
-- staff member can add to, read, and work the waitlist; nothing here needs
-- admin-only gating.
create policy "Authenticated full access" on waitlist_entries
  for all
  using (auth.role() = 'authenticated' and not is_current_user_blocked())
  with check (auth.role() = 'authenticated' and not is_current_user_blocked());

create index if not exists waitlist_entries_status_idx on waitlist_entries (status);
create index if not exists waitlist_entries_earliest_date_idx on waitlist_entries (earliest_date);
create index if not exists waitlist_entries_customer_id_idx on waitlist_entries (customer_id);

grant select, insert, update, delete on waitlist_entries to authenticated;
