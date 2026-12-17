-- Run this once in the Supabase SQL editor, after 002, to add ordering to
-- an appointment's services (so you can arrange them and have that order
-- stick, both in the booking form and on the calendar).

alter table appointment_services add column if not exists position int not null default 0;
