-- Run this once in the Supabase SQL editor. Adds a master display order to
-- services (set from the Services page, with up/down reordering there) and
-- backfills it alphabetically so existing services get a sensible starting
-- order. Bookings now show each appointment's services in this order,
-- rather than a per-booking custom order.

alter table services add column if not exists position int not null default 0;

with ordered as (
  select id, row_number() over (order by name) - 1 as rn
  from services
)
update services s
set position = ordered.rn
from ordered
where s.id = ordered.id;

-- The appointment_services.position column (added in migration 003) is no
-- longer used for ordering — order now comes from services.position — but
-- it's harmless to leave in place.
