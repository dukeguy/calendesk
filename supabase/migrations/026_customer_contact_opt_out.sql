-- "Stop contacting this customer" — a per-customer flag every
-- customer-facing email and SMS checks before sending, independent of the
-- global email_settings/sms_settings toggles (those turn a whole *kind*
-- of message on or off for everyone; this turns off *all* of them for one
-- specific customer who's asked not to be contacted). Any authenticated,
-- non-blocked staff member can set this — it's not admin-gated, unlike
-- the "blocked" flag in the next migration — so whoever is handling the
-- customer when they ask can action it immediately.
alter table customers
  add column if not exists contact_opt_out boolean not null default false;
