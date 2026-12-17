-- Adds a 4-digit PIN to staff (stored as text so leading zeros, e.g. "0042",
-- are preserved). Enforced to be exactly 4 digits when set; left nullable so
-- existing staff aren't broken until a PIN is set for them.
alter table staff add column if not exists pin text;

alter table staff
  drop constraint if exists staff_pin_format;

alter table staff
  add constraint staff_pin_format check (pin is null or pin ~ '^[0-9]{4}$');

-- Two staff members shouldn't share a PIN (ignored while it's null).
create unique index if not exists staff_pin_unique on staff (pin) where pin is not null;
