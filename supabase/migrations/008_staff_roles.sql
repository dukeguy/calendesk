-- Adds access levels to staff: admin (full access), staff (calendar +
-- customers only), kiosk (same as staff, but every save requires a PIN —
-- enforced in the app, see migration 009 for the audit log that records it).
alter table staff add column if not exists role text;

-- Every existing staff member keeps full (admin) access after this upgrade —
-- nobody is locked out of anything they could already do.
update staff set role = 'admin' where role is null;

alter table staff alter column role set not null;
alter table staff alter column role set default 'staff';

alter table staff drop constraint if exists staff_role_check;
alter table staff
  add constraint staff_role_check check (role in ('admin', 'staff', 'kiosk'));
