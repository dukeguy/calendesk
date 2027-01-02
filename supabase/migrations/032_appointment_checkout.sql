-- "Check out" on an appointment: records that the customer paid, and how
-- (cash or bank transfer). Bank transfers also need a separate
-- acknowledgement (from the Admin > Bank Transfers panel) once the money
-- has actually been confirmed in the business's bank account — that's
-- tracked with its own pair of columns, independent of the checkout itself.

alter table appointments
  add column if not exists checked_out_at timestamptz,
  add column if not exists payment_method text,
  add column if not exists checked_out_by_staff_id uuid references staff (id) on delete set null,
  add column if not exists bank_transfer_acknowledged_at timestamptz,
  add column if not exists bank_transfer_acknowledged_by_staff_id uuid references staff (id) on delete set null;

alter table appointments
  drop constraint if exists appointments_payment_method_check;
alter table appointments
  add constraint appointments_payment_method_check
    check (payment_method is null or payment_method in ('cash', 'bank_transfer'));

-- The Bank Transfers admin panel only ever needs "bank transfer, not yet
-- acknowledged" rows — this keeps that lookup cheap as the appointments
-- table grows.
create index if not exists appointments_bank_transfer_pending_idx
  on appointments (payment_method)
  where payment_method = 'bank_transfer' and bank_transfer_acknowledged_at is null;
