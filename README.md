# Calendesk

Internal staff calendar, customer database and service database — a lean
replacement for the booking/calendar part of Fresha, built with Next.js and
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
   — adds an order/position to each appointment's services, so you can
   arrange them and the order sticks.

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
  to book: pick staff, customer, add one or more services one at a time
  (reorder or remove them with the arrows/× on each row), and a start time —
  the end time is set automatically from the combined duration of every
  service added. Click an existing appointment to edit or delete it. Drag an
  appointment to reschedule it, or drag its edge to resize the duration.
  Each service shows as its own colored tag (by category) inside the
  appointment, in the order you arranged them.
- `/staff`, `/customers`, `/services` — simple list + add-new forms for the
  three reference tables appointments link to.
- `/login` — staff sign-in (Supabase Auth, email + password).

## Natural next steps

- Edit/reschedule an appointment by dragging it in the calendar (FullCalendar
  supports this — currently only create/delete are wired up).
- Per-staff calendar filtering (e.g. one calendar per staff member, or a
  resource-view calendar).
- Conflict checking (prevent double-booking the same staff member).
