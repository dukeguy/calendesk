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
10. [`supabase/migrations/011_staff_shifts.sql`](./supabase/migrations/011_staff_shifts.sql)
    — adds `staff_weekly_shifts` (recurring weekly hours) and
    `staff_shift_overrides` (one-off extra working dates or time off), both
    readable by everyone signed in and writable only by admins. Powers the
    new `/shifts` page and the Calendar's per-staff columns/rows.
11. [`supabase/migrations/012_staff_none_role.sql`](./supabase/migrations/012_staff_none_role.sql)
    — adds a fourth role, `none` (see "Access levels" below), and closes off
    customers, appointments and shift data to anyone set to it.
12. [`supabase/migrations/013_staff_shift_rotation.sql`](./supabase/migrations/013_staff_shift_rotation.sql)
    — lets a staff member's weekly schedule rotate over up to 4 weeks
    instead of always being the same every week (see `/shifts` below).
13. [`supabase/migrations/014_appointment_recurrence.sql`](./supabase/migrations/014_appointment_recurrence.sql)
    — lets an appointment be one occurrence of a repeating series (see
    `/calendar` above).
14. [`supabase/migrations/015_staff_position.sql`](./supabase/migrations/015_staff_position.sql)
    — adds a drag-to-reorder position for staff (see `/staff` below), which
    also decides their order on the Calendar.

## Access levels

Each staff member has one of four roles, enforced both in the app and in
the database:

- **admin** — full access to everything, including the Staff, Services and
  Shifts admin screens.
- **staff** — normal use of the Calendar and Customers screens (view, add,
  edit, delete bookings and customers), but no access to Staff, Services or
  Shifts (they can still see who's on shift on the Calendar itself).
- **kiosk** — same as `staff`, but meant for a shared walk-up device with no
  personal login: every save on the Calendar or Customers screens first asks
  for a 4-digit PIN, which must match a real staff member's PIN. That
  confirmation is recorded in `kiosk_action_log` (staff member, action,
  timestamp) — admins can query this table directly in Supabase to see a
  log of what was done from the kiosk and by whom; there's no page for it
  in the app yet.
- **none** — no access at all. For temporarily switching someone off (on
  leave, under review, etc.) without deleting their login, staff record, PIN
  or shift history. Logging in just shows an "Access restricted" page with
  a sign-out button; the database itself blocks every read/write to
  customers, appointments and shifts regardless of what the app shows, so
  this can't be bypassed by calling the API directly either. A `none` user
  can't switch themselves back on — only an admin can change a role.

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

- `/calendar` — the main view, with its own Month / Week / Day switcher and
  Prev / Today / Next controls, plus a date picker next to them to jump
  straight to any date instead of clicking Next repeatedly (independent of
  each other, so switching view keeps your place). Always opens on today,
  with the current time line shown and scrolled into view in Day view. A
  customer's phone number shows next to their name wherever it appears on
  the calendar (events, the Week grid, and the booking popup), so you don't
  need to open Customers to find it. The appointment's total price (the sum
  of its services' prices) shows next to the time, when at least one of its
  services has a price set. An appointment whose end time has already
  passed is shown greyed out, on every view. The staff member's name only
  shows in Month view — Week and Day already group by staff (rows/columns),
  so it'd just repeat what's obvious from the layout.
  - **Month** — a normal month grid.
  - **Week** — staff as rows, days of the week as columns; each cell lists
    that staff member's bookings for the day (click one to edit), shows
    their shift hours (or "Off"), and has a "+ Add" button to book them in
    for that day. Rows shown are whoever's scheduled (or has a booking)
    somewhere that week — this falls back to showing every staff member if
    shifts haven't been set up yet, so the grid is never blank. A day that's
    normally worked but excluded by a one-off override just shows "Off" for
    that cell; the row itself isn't affected.
  - **Day** — one column per staff member who's on shift that day (plus
    anyone with a booking that day even without a shift set, and an
    "Unassigned" column for bookings with no staff member), each a normal
    time-grid column you can drag/resize within. Has its own zoom control
    (down to 5-minute increments). Clicking inside a staff member's column
    defaults a new booking to them. Someone who's normally scheduled that
    day but is excluded by a one-off override keeps their column too —
    labeled "(Off today)" and greyed out, and not clickable to book — rather
    than disappearing. No all-day row (this is a staff booking calendar, not
    one with all-day events). Fills the screen and scrolls its own time grid
    internally — the page itself doesn't scroll — and always opens scrolled
    to the current time, both on first load and whenever you switch to it,
    change date, or refresh.

    These per-staff columns use FullCalendar's "Resource Time Grid" feature,
    which is part of FullCalendar Premium/Scheduler — a paid add-on for
    commercial use. This project is currently running it unlicensed (a
    deliberate, known choice, not a bug): it works fully, but shows FullCalendar's
    own "Your license key is invalid" notice in the bottom-left corner of
    Day view. Revisit this later by either buying a FullCalendar Premium
    license (then set `schedulerLicenseKey` on the `<FullCalendar>` in
    `src/app/calendar/page.tsx`), rebuilding Day view as a custom grid (no
    cost, but loses native drag-to-reschedule/resize there), or dropping to
    FullCalendar's free single-column day view (no cost, loses the
    per-staff columns).

  Click a time slot (or the "New appointment" button) opens a popup
  to book: search and pick a customer (type to filter by first + last name),
  pick staff, search and add one or more services (type to filter — results
  are grouped by category to make them easy to find — click a result to add
  it), then drag the services you've added (⠿ handle) into whatever order
  you want for this specific booking — that order is just for this
  appointment and doesn't affect the Services page or other bookings. The
  end time is set automatically from the combined duration of every service
  added. Saving a booking that falls outside the chosen staff member's
  working hours for that day (not scheduled at all, or outside their shift
  times, overrides included) asks you to confirm before it saves. Click an
  existing appointment to edit or delete it. Drag an
  appointment to reschedule it, or drag its edge to resize the duration.
  Each service shows as its own colored tag (by category) inside the
  appointment, in the order you set. Your chosen Month/Week/Day view and
  Day-view zoom level are remembered per browser.

  Ticking "Repeat this appointment" when booking (new appointments only)
  creates a series — pick how often (weekly, every 2/3/4 weeks, or monthly)
  and whether it ends after a set number of appointments or has "No end
  date" (books out roughly 2 years' worth, since nothing can be truly
  infinite — just repeat it again from the last date if it's still going).
  Each occurrence is its own normal appointment afterwards, shown with a
  small 🔁. Editing one occurrence only changes that one; the booking popup
  shows a note when it's part of a series. Deleting one that's part of a
  series asks whether to delete just that occurrence or every appointment
  in the series.
- `/shifts` (admin only) — set each staff member's normal weekly hours (a
  day-by-day start/end time, or "Off"). Their schedule can repeat weekly, or
  rotate over 2, 3 or 4 weeks — pick a rotation length and a "Week 1 starts
  on" date, then fill in each week's hours on its own tab (switching
  rotation length keeps whatever you'd already entered, trimming or adding
  blank weeks as needed). The weekly schedule table always shows whichever
  week of the rotation is current today. Also add one-off exceptions over a
  date range: "Add" extra working dates (even on a normally-off day) or
  "Off" to mark dates as not working (holiday, sick, etc.) — either
  overrides the weekly schedule for those dates. This is what decides who's
  on shift on the Calendar page; kiosk logins aren't part of it.
- `/staff` — simple list + add-new form, with an optional 4-digit PIN per
  staff member (must be unique). Drag a row up/down by its ⠿ handle to
  reorder it — this is also the order staff appear in on the Calendar (Day
  view's columns left to right, Week view's rows top to bottom). Each staff
  member can also be linked to their Supabase Auth login: create the login
  as usual in Supabase (Authentication → Users), then paste that user's User
  UID into the "Login" column for that staff member. This is just a record
  of which login belongs to which staff member — it doesn't yet change what
  a logged-in staff member can see or do.
- `/customers` — list + add/edit form, with separate First Name / Last Name
  fields. Paged (50 at a time) with a search box (matches name, email or
  phone) — both run as a database query, not a client-side filter, since
  this is meant to scale to thousands of customers.
- `/services` — list + add-new form. Services are grouped into cards by
  category; drag a service up/down within its own category's list to
  reorder it (services can't be dragged into a different category's group).
  This order is used everywhere a service is shown when booking.
- `/admin` (admin only) — pick a from/to date and export a CSV of every
  appointment in that range: one row per service booked, with the
  appointment's date/time, client, staff member, service name and price
  (an appointment with several services repeats across several rows; one
  with none still gets a row, with those two columns blank).
- `/login` — staff sign-in (Supabase Auth, email + password).

## Natural next steps

- Conflict checking (prevent double-booking the same staff member).
- A page for admins to browse `kiosk_action_log` instead of querying it
  directly in Supabase.
