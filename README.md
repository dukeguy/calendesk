# Calendesk

Internal staff calendar, customer database and service database — built with Next.js and
Supabase. No public client-facing booking page; this is a staff-only tool.

## Stack

- **Next.js 14** (App Router, TypeScript) — the app itself
- **Supabase** — Postgres database + staff authentication, fully managed
- **FullCalendar** — the calendar UI
- **Vercel** — hosting, auto-deploys on every push to `main`

## Updating an existing project (added service categories)

If you already ran `schema.sql` once and have data in Supabase, run these in
the SQL editor too (in order — new projects don't need either, `schema.sql`
already includes both):

1. [`supabase/migrations/001_add_service_category.sql`](./supabase/migrations/001_add_service_category.sql)
   — adds the `category` column to `services`.
2. [`supabase/migrations/002_appointments_multiple_services.sql`](./supabase/migrations/002_appointments_multiple_services.sql)
   — lets one appointment have several services instead of just one (moves
   `appointments.service_id` into a new `appointment_services` table and
   drops the old column).
3. [`supabase/migrations/003_appointment_services_position.sql`](./supabase/migrations/003_appointment_services_position.sql)
   — adds a `position` column to `appointment_services` (no longer used for
   ordering — see migration 004 — but harmless to run).
4. [`supabase/migrations/004_services_position.sql`](./supabase/migrations/004_services_position.sql)
   — adds a display order to `services`, reorderable (by drag) within each
   category from the Services page. Bookings display services grouped by
   category, then in this order.
5. [`supabase/migrations/005_customers_first_last_name.sql`](./supabase/migrations/005_customers_first_last_name.sql)
   — splits `customers.full_name` into `first_name` and `last_name`.
6. [`supabase/migrations/006_staff_pin.sql`](./supabase/migrations/006_staff_pin.sql)
   — adds a `pin` column to `staff` (a 4-digit code, unique per staff member).
7. [`supabase/migrations/007_staff_user_id.sql`](./supabase/migrations/007_staff_user_id.sql)
   — adds a `user_id` column to `staff`, linking a staff row to their Supabase
   Auth login (one login per staff member).
8. [`supabase/migrations/008_staff_roles.sql`](./supabase/migrations/008_staff_roles.sql)
   — adds a `role` column to `staff` (`admin` / `staff` / `kiosk`). **Every
   existing staff member is set to `admin`** by this migration, so nobody
   loses access they already had — change roles afterwards on the Staff page.
9. [`supabase/migrations/009_rbac_policies_and_audit_log.sql`](./supabase/migrations/009_rbac_policies_and_audit_log.sql)
   — enforces access levels in the database itself (not just the app's
   screens — see "Access levels" below), and adds a `kiosk_action_log` table.
   **Before running this one**, make sure your own login is linked to a
   staff row with role `admin` (Staff page → Login column), or you'll lock
   yourself out of the Staff/Services admin screens until you fix it via the
   SQL editor (which always bypasses these rules).

## Access levels

Each staff member has one of three roles, enforced both in the app and in
the database:

- **admin** — full access to everything, including the Staff and Services
  admin screens.
- **staff** — normal use of the Calendar and Customers screens (view, add,
  edit, delete bookings and customers), but no access to Staff or Services.
- **kiosk** — same as `staff`, but meant for a shared walk-up device with no
  personal login: every save on the Calendar or Customers screens first asks
  for a 4-digit PIN, which must match a real staff member's PIN. That
  confirmation is recorded in `kiosk_action_log` (staff member, action,
  timestamp) — admins can query this table directly in Supabase to see a
  log of what was done from the kiosk and by whom; there's no page for it
  in the app yet.

Set a staff member's role from their Add/Edit form on the Staff page.

## One-time setup

1. **Create a Supabase project** at [supabase.com](https://supabase.com).
2. **Run the schema**: open the SQL Editor in your Supabase project, paste
   the contents of [`supabase/schema.sql`](./supabase/schema.sql), and run it.
   This creates the `staff`, `customers`, `services` and `appointments`
   tables with row-level security (only logged-in users can read/write).
3. **Create staff logins**: in Supabase, go to Authentication > Users > Add
   user, and create one login per staff member (email + password). There's
   no public sign-up page by design — accounts are created by you in the
   Supabase dashboard.
4. **Get your API keys**: Settings > API in Supabase gives you the Project
   URL and the `anon` public key.
5. **Set environment variables**:
   - Locally: copy `.env.local.example` to `.env.local` and fill in the two
     values from step 4.
   - On Vercel: Project Settings > Environment Variables, add the same two
     keys (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`).
6. **Install dependencies and run locally**:
   ```bash
   npm install
   npm run dev
   ```
   Then open http://localhost:3000 — it redirects to `/login`.

Pushing to `main` deploys automatically on Vercel once the project is
connected (which it already is).

## What's here

- `/calendar` — the main view: a FullCalendar week/day/month calendar.
  Double-click a time slot (or the "New appointment" button) opens a popup
  to book: search and pick a customer (type to filter by first + last name),
  pick staff, search and add one or more services (type to filter — results
  are grouped by category to make them easy to find — click a result to add
  it), then drag the services you've added (⠿ handle) into whatever order
  you want for this specific booking — that order is just for this
  appointment and doesn't affect the Services page or other bookings. The
  end time is set automatically from the combined duration of every service
  added. Click an existing appointment to edit or delete it. Drag an
  appointment to reschedule it, or drag its edge to resize the duration.
  Each service shows as its own colored tag (by category) inside the
  appointment, in the order you set.
- `/staff` — simple list + add-new form, with an optional 4-digit PIN per
  staff member (must be unique). Each staff member can also be linked to
  their Supabase Auth login: create the login as usual in Supabase
  (Authentication → Users), then paste that user's User UID into the
  "Login" column for that staff member. This is just a record of which
  login belongs to which staff member — it doesn't yet change what a
  logged-in staff member can see or do.
- `/customers` — list + add/edit form, with separate First Name / Last Name
  fields. Paged (50 at a time) with a search box (matches name, email or
  phone) — both run as a database query, not a client-side filter, since
  this is meant to scale to thousands of customers.
- `/services` — list + add-new form. Services are grouped into cards by
  category; drag a service up/down within its own category's list to
  reorder it (services can't be dragged into a different category's group).
  This order is used everywhere a service is shown when booking.
- `/login` — staff sign-in (Supabase Auth, email + password).

## Natural next steps

- Edit/reschedule an appointment by dragging it in the calendar (FullCalendar
  supports this — currently only create/delete are wired up).
- Per-staff calendar filtering (e.g. one calendar per staff member, or a
  resource-view calendar).
- Conflict checking (prevent double-booking the same staff member).
