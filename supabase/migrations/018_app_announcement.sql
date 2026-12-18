-- A single site-wide announcement banner, set from the Admin page, shown as
-- a scrolling bar across the top of the app for every logged-in staff
-- member. Deliberately a single row (id is pinned to 1) rather than a list
-- of banners — there's only ever one thing showing at a time, which keeps
-- this simple to maintain: toggle it on/off and edit the message in place,
-- no history of old banners to clean up.

create table if not exists app_announcement (
  id int primary key default 1,
  message text not null default '',
  enabled boolean not null default false,
  severity text not null default 'info' check (severity in ('info', 'warning', 'urgent')),
  updated_at timestamptz not null default now(),
  check (id = 1)
);

insert into app_announcement (id) values (1) on conflict (id) do nothing;

alter table app_announcement enable row level security;

-- Any logged-in, non-blocked staff member can see the banner.
create policy "Authenticated read access" on app_announcement
  for select using (auth.role() = 'authenticated' and not is_current_user_blocked());

-- Only admins can change it.
create policy "Admin update access" on app_announcement
  for update using (is_current_user_admin()) with check (is_current_user_admin());

grant select, update on app_announcement to authenticated;
