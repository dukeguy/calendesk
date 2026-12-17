-- Links a staff member to their Supabase Auth login account (the account is
-- still created the usual way, in Supabase's Authentication > Users screen —
-- this just records which auth user a staff row belongs to). Nullable (not
-- every staff member needs a login yet) and unique (one login per staff
-- member, one staff member per login).
alter table staff add column if not exists user_id uuid references auth.users(id) on delete set null;

create unique index if not exists staff_user_id_unique on staff (user_id) where user_id is not null;
