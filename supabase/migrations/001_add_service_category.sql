-- Run this once in the Supabase SQL editor: adds a Category field to
-- existing `services` rows (your table already exists, so schema.sql alone
-- won't pick this up — run this migration instead).

alter table services add column if not exists category text;

alter table services drop constraint if exists services_category_check;

alter table services
  add constraint services_category_check
  check (
    category in (
      'Nails',
      'Toes',
      'Waxing',
      'Eyelash/brow Extensions/Tints/Lifts',
      'Cambridge'
    )
  );

-- Existing services you already added will have category = null until you
-- edit them and pick one from the dropdown.
