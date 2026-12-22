-- Cancelling an appointment or marking it as a no-show no longer deletes
-- the row — it's kept on record (and so still shows up in the customer's
-- appointment history) with its status changed instead. Outright deleting
-- a row is still possible (admin-only, from the Calendar) for genuine
-- mistakes, e.g. a duplicate booking.
alter table appointments
  add column if not exists status text not null default 'booked';

alter table appointments
  drop constraint if exists appointments_status_check;
alter table appointments
  add constraint appointments_status_check check (status in ('booked', 'cancelled', 'no_show'));

create index if not exists appointments_status_idx on appointments (status);

-- A fourth on/off switch for the no-show email, same pattern as the other
-- customer email settings.
alter table email_settings
  add column if not exists send_no_show boolean not null default true;
