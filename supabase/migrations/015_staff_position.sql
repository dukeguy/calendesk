-- Lets staff be put in a chosen order on the Staff page by dragging, which
-- is also the order they appear in on the Calendar: Day view's columns left
-- to right, and Week view's rows top to bottom.

alter table staff add column if not exists position int not null default 0;

-- Existing rows get a deterministic starting order (alphabetical by name)
-- instead of all sharing position 0, so the first visit to the Staff page
-- shows a sensible order rather than database insertion order.
with ordered as (
  select id, row_number() over (order by full_name) - 1 as rn
  from staff
)
update staff
set position = ordered.rn
from ordered
where staff.id = ordered.id;
