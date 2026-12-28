-- Admin-only "block" — stops a customer being booked into any NEW
-- appointment (an existing/future appointment already on the books isn't
-- touched by this; it only stops new bookings, new instances of a
-- recurring series included). A deliberately separate concept from a
-- staff member's own role='none' blocking (is_current_user_blocked()) —
-- that one is about a staff member's own access to the app; this one is
-- about whether a customer may be booked at all.
alter table customers
  add column if not exists blocked boolean not null default false;

-- Only an admin may change the blocked flag — everything else about a
-- customer (name, phone, email, notes, contact_opt_out) stays editable by
-- any authenticated, non-blocked staff member under the existing
-- "Authenticated update access" policy; this trigger narrows just this
-- one column, the same pattern as
-- staff_prevent_self_privilege_escalation_trg for staff.role.
create or replace function customers_prevent_non_admin_block_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.blocked is distinct from old.blocked and not is_current_user_admin() then
    raise exception 'Only an admin can block or unblock a customer.';
  end if;
  return new;
end;
$$;

drop trigger if exists customers_prevent_non_admin_block_change_trg on customers;
create trigger customers_prevent_non_admin_block_change_trg
  before update on customers
  for each row
  execute function customers_prevent_non_admin_block_change();

-- Belt-and-braces against a blocked customer being booked via any path,
-- the app's own UI check included — a new appointment for a blocked
-- customer is rejected at the database itself, not just hidden in the
-- UI. Fires on insert only, so an appointment already on the books for a
-- customer who's since been blocked can still be edited, moved, or
-- cancelled as normal — this only stops *new* bookings.
create or replace function appointments_prevent_blocked_customer()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.customer_id is not null and exists (
    select 1 from customers c where c.id = new.customer_id and c.blocked
  ) then
    raise exception 'This customer is blocked and cannot be booked in.';
  end if;
  return new;
end;
$$;

drop trigger if exists appointments_prevent_blocked_customer_trg on appointments;
create trigger appointments_prevent_blocked_customer_trg
  before insert on appointments
  for each row
  execute function appointments_prevent_blocked_customer();
