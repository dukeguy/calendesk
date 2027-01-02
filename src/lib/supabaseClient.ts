import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  // Thrown only at request/build time, not at import time in a way that
  // breaks static analysis — but makes the missing-env-var case obvious
  // instead of a cryptic network error.
  console.warn(
    "Supabase env vars are missing. Set NEXT_PUBLIC_SUPABASE_URL and " +
      "NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local (and in Vercel's project settings)."
  );
}

export const supabase = createClient(supabaseUrl ?? "", supabaseAnonKey ?? "");

export type StaffRole = "admin" | "staff" | "kiosk" | "none";

export type Staff = {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  pin: string | null;
  user_id: string | null;
  role: StaffRole;
  created_at: string;
  // How many weeks their weekly schedule rotates over (1 = the same every
  // week, up to 4), and the date (a Sunday) that counts as week 1 of the
  // rotation — see staff_weekly_shifts.cycle_week.
  shift_cycle_weeks: number;
  shift_cycle_anchor: string;
  // Drag-to-reorder position, set on the Staff page — this is also the
  // order staff appear in on the Calendar (Day view's columns left to
  // right, Week view's rows top to bottom).
  position: number;
};

export type Customer = {
  id: string;
  first_name: string;
  last_name: string | null;
  email: string | null;
  phone: string | null;
  notes: string | null;
  // Don't send this customer any email/SMS (reminders, thank-you,
  // confirmation) — distinct from `blocked` below. Any staff member can
  // set this.
  contact_opt_out: boolean;
  // Admin-only: this customer can't be booked into a new appointment
  // (enforced at the database level too — see migration 027). Existing
  // appointments already on the books aren't affected.
  blocked: boolean;
  // When they were last patch tested, for lash/brow tint, lift or
  // extension services — null if never recorded. Any staff member can set
  // this (whoever does the test records it); see migration 029.
  patch_test_at: string | null;
  patch_test_notes: string | null;
  // Their birthday. Only the month and day are ever read anywhere in the
  // app (see the Calendar page's birthday note) — whatever year happens to
  // be stored is never looked at or shown.
  birthday: string | null;
  created_at: string;
};

export function customerFullName(c: Pick<Customer, "first_name" | "last_name">): string {
  return [c.first_name, c.last_name].filter(Boolean).join(" ");
}

export type WaitlistStatus = "waiting" | "booked" | "cancelled";

export type WaitlistEntry = {
  id: string;
  customer_id: string;
  // The window they're waiting for: a specific day (earliest === latest),
  // "any day this week" (a short range), or "whenever" (latest_date null —
  // no end to the search).
  earliest_date: string;
  latest_date: string | null;
  // An optional preferred staff member — null means they don't mind who.
  staff_id: string | null;
  // Free text: which service(s), a time-of-day preference, anything else —
  // deliberately not a structured link to services, since staff contact
  // these customers by hand rather than this driving an automatic booking.
  notes: string | null;
  status: WaitlistStatus;
  created_at: string;
  created_by_staff_id: string | null;
  resolved_at: string | null;
  resolved_by_staff_id: string | null;
};

// A staff sign-off on a flagged appointment from the Issues page ("we know
// about this clash and we're fine with it"). One row per appointment —
// deleting the row is how an issue goes back to being "live" again.
export type IssueAcknowledgement = {
  id: string;
  appointment_id: string;
  acknowledged_at: string;
  acknowledged_by_staff_id: string | null;
};

export type Service = {
  id: string;
  name: string;
  duration_minutes: number;
  price: number | null;
  category: string | null;
  position: number;
  created_at: string;
};

// 'booked' unless cancelled or marked as a no-show — either of those keeps
// the row (and its place in the customer's history) rather than deleting
// it. Only an outright delete (admin-only) removes the record.
export type AppointmentStatus = "booked" | "cancelled" | "no_show";

// How a checked-out appointment was paid. A bank transfer also needs a
// separate acknowledgement once the money is confirmed in the bank account
// — see bank_transfer_acknowledged_at below.
export type PaymentMethod = "cash" | "bank_transfer";

export type Appointment = {
  id: string;
  staff_id: string | null;
  customer_id: string | null;
  start_time: string;
  end_time: string;
  notes: string | null;
  status: AppointmentStatus;
  created_at: string;
  checked_out_at: string | null;
  payment_method: PaymentMethod | null;
  checked_out_by_staff_id: string | null;
  bank_transfer_acknowledged_at: string | null;
  bank_transfer_acknowledged_by_staff_id: string | null;
};

// One appointment can have one or more services (many-to-many join).
export type AppointmentService = {
  appointment_id: string;
  service_id: string;
};

// A grey, non-bookable slot on the Calendar (lunch, admin time, etc) with a
// free-text label instead of a customer/service booking. staff_id null
// shows it in the "Unassigned" column/row, same as an unassigned appointment.
export type BlockedTime = {
  id: string;
  staff_id: string | null;
  start_time: string;
  end_time: string;
  label: string | null;
  created_at: string;
};

export type FeedbackCategory = "bug" | "idea" | "other";
export type FeedbackStatus = "open" | "fixed" | "wont_fix";

// A beta tester's in-app note (bug/idea/other), reviewed on the Admin page.
export type Feedback = {
  id: string;
  staff_id: string | null;
  message: string;
  category: FeedbackCategory;
  page: string | null;
  status: FeedbackStatus;
  created_at: string;
};

export type UpdateKind = "added" | "fixed" | "changed" | "removed" | "testing" | "note";

// One entry in the staff-visible "what's changed" log — posted by an admin,
// either as a reply to a specific Feedback row (feedback_id set) or as a
// standalone note (feedback_id null). See the Updates page and the Admin
// page's Feedback panel.
export type UpdateLogEntry = {
  id: string;
  created_at: string;
  author_staff_id: string | null;
  kind: UpdateKind;
  message: string;
  feedback_id: string | null;
  // A plain-text copy of the feedback's own message, taken at the moment a
  // reply is posted — not a live join. Lets the public Updates page (and
  // anyone else without admin access to the feedback table itself) show
  // what was actually reported, not just the admin's reply to it. Null for
  // a standalone entry with no feedback behind it.
  feedback_message: string | null;
};

export type AnnouncementSeverity = "info" | "warning" | "urgent";

// The single site-wide announcement banner row — set on the Admin page,
// shown to every logged-in staff member. Always id = 1 (a singleton).
export type AppAnnouncement = {
  id: number;
  message: string;
  enabled: boolean;
  severity: AnnouncementSeverity;
  updated_at: string;
};

// Global on/off switches for each kind of customer email — set on the
// Admin page. Always id = 1 (a singleton), same pattern as
// AppAnnouncement. Checked before every send: client-side before the
// confirmation email or the "email the customer?" prompts on
// cancel/move, and server-side by the two cron routes before sending a
// reminder or thank-you.
export type EmailSettings = {
  id: number;
  send_confirmation: boolean;
  send_cancelled: boolean;
  send_moved: boolean;
  send_reminder: boolean;
  send_thank_you: boolean;
  send_no_show: boolean;
  updated_at: string;
};

// Singleton row (id pinned to 1) gating the one SMS CalenDesk sends — the
// 24-hour reminder — same pattern as EmailSettings above, read client-side
// on the Admin page and server-side by the SMS cron route before sending.
export type SmsSettings = {
  id: number;
  send_reminder: boolean;
  updated_at: string;
};

// A staff member's recurring weekly schedule — one row per weekday they
// work. No row for a given day_of_week means they don't normally work it.
// 0 = Sunday … 6 = Saturday.
export type WeeklyShift = {
  id: string;
  staff_id: string;
  // Which week of the staff member's rotation this row applies to: 0 for a
  // plain weekly schedule, 0..shift_cycle_weeks-1 for a rotating one.
  cycle_week: number;
  day_of_week: number;
  start_time: string;
  end_time: string;
  created_at: string;
};

// A one-off exception to the weekly schedule over a date range: either
// extra working hours ("add") or time off ("off"), which both override
// whatever the weekly schedule says for those dates.
export type ShiftOverride = {
  id: string;
  staff_id: string;
  start_date: string;
  end_date: string;
  type: "add" | "off";
  start_time: string | null;
  end_time: string | null;
  note: string | null;
  created_at: string;
};
