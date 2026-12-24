-- A running "what's changed" log, written by admins, visible to every
-- signed-in staff member (not just admins — unlike the feedback table
-- itself, which stays admin-only). Two ways an entry gets created:
--
--   1. As a direct reply to a specific piece of feedback someone submitted
--      (feedback_id set) — shown inline under that submission in the admin
--      Feedback panel, so the admin can see what they already told the
--      reporter.
--   2. As a standalone note with nothing prompting it (feedback_id left
--      null) — "added the SMS reminder", "removed the old export button",
--      "please test X", etc.
--
-- Either way it lands in the same list on the new Updates page, which any
-- signed-in, non-blocked staff member can read.

create table if not exists updates_log (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  author_staff_id uuid references staff (id) on delete set null,
  kind text not null default 'changed'
    check (kind in ('added', 'fixed', 'changed', 'removed', 'testing', 'note')),
  message text not null,
  feedback_id uuid references feedback (id) on delete set null
);

alter table updates_log enable row level security;

create policy "Authenticated read access" on updates_log
  for select using (auth.role() = 'authenticated' and not is_current_user_blocked());

create policy "Admin insert access" on updates_log
  for insert with check (is_current_user_admin());

create policy "Admin update access" on updates_log
  for update using (is_current_user_admin()) with check (is_current_user_admin());

create policy "Admin delete access" on updates_log
  for delete using (is_current_user_admin());

create index if not exists updates_log_created_at_idx on updates_log (created_at desc);
create index if not exists updates_log_feedback_id_idx on updates_log (feedback_id);

grant select, insert, update, delete on updates_log to authenticated;
