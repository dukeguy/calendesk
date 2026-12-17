-- Beta-tester feedback: a lightweight in-app way for any staff member to
-- flag a bug, suggest an idea, or leave any other note, without leaving
-- the app. Submissions are reviewed on the Admin page, where each one can
-- be marked fixed / won't fix (or reopened).
--
-- Anyone logged in (not blocked) can submit feedback, but only admins can
-- see or manage the list — it's for the people running the beta, not a
-- public suggestion box everyone can read.

create table if not exists feedback (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid references staff (id) on delete set null,
  message text not null,
  category text not null default 'other' check (category in ('bug', 'idea', 'other')),
  -- Which page they were on when they submitted it (e.g. "/calendar") —
  -- handy context for a bug report, captured automatically.
  page text,
  status text not null default 'open' check (status in ('open', 'fixed', 'wont_fix')),
  created_at timestamptz not null default now()
);

alter table feedback enable row level security;

create policy "Authenticated insert access" on feedback
  for insert with check (auth.role() = 'authenticated' and not is_current_user_blocked());

create policy "Admin read access" on feedback
  for select using (is_current_user_admin());

create policy "Admin update access" on feedback
  for update using (is_current_user_admin()) with check (is_current_user_admin());

create policy "Admin delete access" on feedback
  for delete using (is_current_user_admin());

create index if not exists feedback_status_idx on feedback (status);
create index if not exists feedback_created_at_idx on feedback (created_at);

grant select, insert, update, delete on feedback to authenticated;
