-- Lets any logged-in staff member update their OWN staff row (so they can
-- change their own PIN from the app), without giving them admin's full
-- write access to every staff row. A trigger stops a non-admin from
-- changing role or user_id on themselves (or anyone), so this can't be used
-- to self-promote to admin or re-point someone else's login.

create policy "Self update access" on staff
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());

create or replace function staff_prevent_self_privilege_escalation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not is_current_user_admin() then
    if new.role is distinct from old.role then
      raise exception 'Only an admin can change a staff member''s role.';
    end if;
    if new.user_id is distinct from old.user_id then
      raise exception 'Only an admin can change which login a staff member is linked to.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists staff_prevent_self_privilege_escalation_trg on staff;
create trigger staff_prevent_self_privilege_escalation_trg
  before update on staff
  for each row
  execute function staff_prevent_self_privilege_escalation();
