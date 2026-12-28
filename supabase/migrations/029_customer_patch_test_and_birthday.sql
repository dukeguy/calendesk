-- Patch test record, for lash/brow tint, lift and extension services (the
-- "Eyelash/brow Extensions/Tints/Lifts" category) — these need a patch test
-- beforehand, and it's easy to forget or lose track of. Any staff member
-- can set this, same access level as everything else on the customer
-- record (not admin-gated).
alter table customers
  add column if not exists patch_test_at date,
  add column if not exists patch_test_notes text;

-- Birthday. Only the month and day are ever used (see the Calendar page's
-- upcoming-birthday note) — the year is never read anywhere in the app, so
-- whatever year a staff member happens to pick when entering it doesn't
-- matter.
alter table customers
  add column if not exists birthday date;
