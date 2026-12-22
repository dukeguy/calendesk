-- Allows the same service to be booked more than once on one appointment
-- (e.g. two coats of something, or two people's worth of the same add-on).
--
-- appointment_services previously had primary key (appointment_id,
-- service_id), which meant a service could only be linked to a given
-- appointment once. `position` (the booking's own ordering of its
-- services, already stored and always assigned as a sequential 0, 1, 2...
-- per appointment) is already unique per appointment on its own, so it can
-- take over as the uniqueness guarantee instead, freeing service_id to
-- repeat.

alter table appointment_services drop constraint appointment_services_pkey;
alter table appointment_services add primary key (appointment_id, position);
