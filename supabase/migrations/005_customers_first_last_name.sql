-- Run this once in the Supabase SQL editor. Splits customers.full_name into
-- first_name and last_name. Existing names are split on the first space
-- (so "Jane Mary Smith" becomes first_name "Jane", last_name "Mary Smith");
-- adjust any that split oddly afterwards in the Customers page.

alter table customers add column if not exists first_name text;
alter table customers add column if not exists last_name text;

update customers
set
  first_name = case
    when position(' ' in full_name) > 0 then split_part(full_name, ' ', 1)
    else full_name
  end,
  last_name = case
    when position(' ' in full_name) > 0
      then nullif(trim(substring(full_name from position(' ' in full_name) + 1)), '')
    else null
  end
where first_name is null;

alter table customers alter column first_name set not null;

alter table customers drop column if exists full_name;
