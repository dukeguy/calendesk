-- Carries the original feedback text onto a reply entry, as a plain copy
-- made at the moment the reply is posted — not a live reference. Needed
-- because the feedback table itself is admin-only (see 017_feedback.sql),
-- so a non-admin reading the public Updates page couldn't otherwise see
-- what was actually reported, only the admin's reply to it. Taking a copy
-- also means the quoted text survives even if the feedback row is later
-- deleted, and never changes retroactively if the original report is edited
-- (it can't be, today, but this stays correct if that changes).

alter table updates_log add column if not exists feedback_message text;
