"use client";

import { useEffect, useMemo, useRef, useState, FormEvent, TouchEvent } from "react";
import { useRouter } from "next/navigation";
import { useDragReorder } from "@/lib/useDragReorder";
import FullCalendar from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/daygrid";
import timeGridPlugin from "@fullcalendar/timegrid";
import interactionPlugin from "@fullcalendar/interaction";
import resourcePlugin from "@fullcalendar/resource";
import resourceTimeGridPlugin from "@fullcalendar/resource-timegrid";
import type { EventClickArg, EventInput, EventDropArg, EventContentArg, DateSelectArg } from "@fullcalendar/core";
import type { DateClickArg, EventResizeDoneArg } from "@fullcalendar/interaction";
import AuthGuard from "@/components/AuthGuard";
import NavBar from "@/components/NavBar";
import PinConfirmModal from "@/components/PinConfirmModal";
import {
  supabase,
  Staff,
  Customer,
  Service,
  WeeklyShift,
  ShiftOverride,
  BlockedTime,
  EmailSettings,
  AppointmentStatus,
  PaymentMethod,
  customerFullName,
} from "@/lib/supabaseClient";
import { useCurrentStaff } from "@/lib/useCurrentStaff";
import { logKioskAction } from "@/lib/logKioskAction";
import { sendAppointmentEmail } from "@/lib/email/sendAppointmentEmail";
import { getCategoryColor, getCategoryTextColor, groupByCategory } from "@/lib/categories";
import { summarizeServiceNames } from "@/lib/serviceNameSummary";
import { toProperCase } from "@/lib/textCase";
import {
  DAY_NAMES_SHORT,
  addDays,
  formatTimeLabel,
  formatTimeOfDay,
  getEffectiveShift,
  isWeeklyScheduledWorking,
  startOfWeek,
} from "@/lib/shifts";

// Zoom levels, in minutes per grid slot — larger is more "zoomed out" (more
// time fits on screen), smaller is more "zoomed in" (finer detail, taller
// rows). Each divides evenly into 30, so a single 30-minute label interval
// always lines up with the grid.
const ZOOM_LEVELS = [60, 30, 15, 10, 5];
const DEFAULT_ZOOM_MINUTES = 30;

type ViewMode = "month" | "week" | "day";
// First-time visitors (nothing saved yet) land on Day view, so today and the
// current-time red line are visible right away. Once someone picks a view,
// their choice is remembered per browser (see normalizeStoredView below) and
// takes over from this default.
const DEFAULT_VIEW_MODE: ViewMode = "day";

/** Reads an older stored value (FullCalendar view-type strings) as well as
 * the new "month"/"week"/"day" values, so nobody's remembered view breaks.
 * Only a genuinely missing/unrecognized value falls back to the default —
 * an explicitly-saved "week" (or "day") must keep meaning what it says. */
function normalizeStoredView(stored: string | null): ViewMode {
  if (stored === "dayGridMonth" || stored === "month") return "month";
  if (stored === "timeGridWeek" || stored === "week") return "week";
  if (stored === "timeGridDay" || stored === "day") return "day";
  return DEFAULT_VIEW_MODE;
}

// The visible time range in day/week view — keep in sync with slotMinTime /
// slotMaxTime on <FullCalendar> below.
const SLOT_MIN_MINUTES = 7 * 60; // 07:00
const SLOT_MAX_MINUTES = 21 * 60; // 21:00

// Where the day/week view should be scrolled to on first load, so "now" is
// in view rather than off the top of the screen. Puts the current time
// about an hour from the top of the visible area, clamped to the visible
// slot range.
function initialScrollTime(): string {
  const now = new Date();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const target = Math.min(
    Math.max(nowMinutes - 60, SLOT_MIN_MINUTES),
    SLOT_MAX_MINUTES
  );
  const hh = String(Math.floor(target / 60)).padStart(2, "0");
  const mm = String(target % 60).padStart(2, "0");
  return `${hh}:${mm}:00`;
}
const ZOOM_STORAGE_KEY = "calendesk.calendarZoomMinutes";
const VIEW_STORAGE_KEY = "calendesk.calendarView";

type ServiceRef = {
  id: string;
  name: string;
  category: string | null;
  price: number | null;
};

// One booked instance of a service on the appointment being created/edited.
// `id` is a unique per-slot key (not the service's own id — the same
// service can be booked more than once, so its id alone wouldn't be
// unique); `serviceId` is the real service id, used for saving and for
// looking anything up against the services catalog.
type ServiceSlot = Service & { id: string; serviceId: string };

/** "£12.50" — used for a single service's price and an appointment's total. */
function formatPrice(amount: number): string {
  return `£${amount.toFixed(2)}`;
}

type AppointmentRow = {
  id: string;
  staff_id: string | null;
  customer_id: string | null;
  start_time: string;
  end_time: string;
  notes: string | null;
  recurrence_id: string | null;
  recurrence_rule: string | null;
  status: AppointmentStatus;
  staff: { full_name: string } | null;
  // Who cancelled/marked-no-show this appointment and when — set whenever
  // its status last changed away from "booked" (see performCancel /
  // performNoShow / the Customers page's status-change flow).
  status_changed_at: string | null;
  status_changed_staff: { full_name: string } | null;
  // Who last changed this appointment's date/time and when — set by any
  // reschedule: editing the time in the form, or dragging/resizing it on
  // the calendar.
  rescheduled_at: string | null;
  rescheduled_staff: { full_name: string } | null;
  // Set once the customer has paid at checkout — see handleCheckout below.
  checked_out_at: string | null;
  payment_method: PaymentMethod | null;
  checked_out_staff: { full_name: string } | null;
  customers: {
    first_name: string;
    last_name: string | null;
    phone: string | null;
    email: string | null;
    contact_opt_out: boolean;
    patch_test_at: string | null;
    birthday: string | null;
  } | null;
  appointment_services: {
    service_id: string;
    position: number | null;
    services: {
      name: string;
      category: string | null;
      duration_minutes: number;
      price: number | null;
    } | null;
  }[];
};

function toLocalInputValue(date: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

/** "22 Dec 2026 at 14:58" — used for the cancelled/no-show/rescheduled-by audit lines. */
function formatAuditDateTime(iso: string): string {
  const d = new Date(iso);
  return `${d.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  })} at ${formatTimeOfDay(d)}`;
}

/** Date-only "YYYY-MM-DD" (local, not UTC) for an <input type="date">. */
function toLocalDateValue(date: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Adds `minutes` to a datetime-local input value, returning the same format. */
function addMinutesToLocalValue(value: string, minutes: number): string {
  const d = new Date(value);
  d.setMinutes(d.getMinutes() + minutes);
  return toLocalInputValue(d);
}

function isSameLocalDate(iso: string, date: Date): boolean {
  const d = new Date(iso);
  return (
    d.getFullYear() === date.getFullYear() &&
    d.getMonth() === date.getMonth() &&
    d.getDate() === date.getDate()
  );
}

function isWithinInclusive(date: Date, start: Date, endExclusive: Date): boolean {
  return date >= start && date < endExclusive;
}

type RepeatFrequency =
  | "weekly"
  | "biweekly"
  | "every3"
  | "every4"
  | "every5"
  | "every6"
  | "every7"
  | "every8"
  | "monthly";

// "one": just the occurrence being edited/cancelled. "following": that
// occurrence plus every later one in the same repeating series (identified
// by start_time >= the occurrence's original start_time) — never anything
// that's already in the past.
type RecurrenceScope = "one" | "following";

const REPEAT_OPTIONS: { value: RepeatFrequency; label: string }[] = [
  { value: "weekly", label: "Weekly" },
  { value: "biweekly", label: "Every 2 weeks" },
  { value: "every3", label: "Every 3 weeks" },
  { value: "every4", label: "Every 4 weeks" },
  { value: "every5", label: "Every 5 weeks" },
  { value: "every6", label: "Every 6 weeks" },
  { value: "every7", label: "Every 7 weeks" },
  { value: "every8", label: "Every 8 weeks" },
  { value: "monthly", label: "Monthly" },
];

function repeatLabel(frequency: RepeatFrequency): string {
  return REPEAT_OPTIONS.find((o) => o.value === frequency)?.label ?? "Weekly";
}

// The reverse of repeatLabel (plus the ", no end date" suffix it sometimes
// carries) — used to pre-fill "Change repeat settings" with the series'
// current frequency/end-mode, rather than resetting it to the defaults.
// The occurrence count itself isn't recoverable from the label, so that
// field just starts at the usual default either way.
function parseRecurrenceLabel(label: string | null): {
  frequency: RepeatFrequency;
  endMode: "count" | "noEnd";
} {
  const endMode: "count" | "noEnd" = label?.endsWith(", no end date") ? "noEnd" : "count";
  const base = (label ?? "").replace(/, no end date$/, "");
  const match = REPEAT_OPTIONS.find((o) => o.label === base);
  return { frequency: match?.value ?? "weekly", endMode };
}

// There's no true "forever" with materialized rows — "No end" instead books
// out a generous, concrete horizon (roughly 2 years) for each frequency, so
// it behaves like "no end" in practice without ever-growing, unbounded data.
const NO_END_OCCURRENCE_COUNT: Record<RepeatFrequency, number> = {
  weekly: 104,
  biweekly: 52,
  every3: 35,
  every4: 26,
  every5: 21,
  every6: 18,
  every7: 15,
  every8: 13,
  monthly: 24,
};
const MAX_OCCURRENCES = 104;

// Services in this category need a patch test beforehand (allergic
// reaction risk) — must match the exact category string in
// src/lib/categories.ts. How long a patch test stays valid before it
// should be redone varies by insurer/product — 6 months is a common
// default; change this if yours specifies otherwise.
const PATCH_TEST_CATEGORY = "Eyelash/brow Extensions/Tints/Lifts";
const PATCH_TEST_VALIDITY_MONTHS = 6;

// How many days either side of a customer's birthday counts as "upcoming"
// for the note shown on their appointment.
const BIRTHDAY_NOTE_WINDOW_DAYS = 7;

/** Signed day difference from `referenceDate` to the nearest occurrence of
 * `monthDayDateStr`'s month/day (the year in that string is never read) —
 * positive if it's still to come, negative if it's already passed, picking
 * whichever of last year's/this year's/next year's occurrence is closest
 * so it wraps correctly across a year boundary either direction. */
function daysToNearestAnnualDate(monthDayDateStr: string, referenceDate: Date): number {
  const d = new Date(`${monthDayDateStr}T00:00:00`);
  const month = d.getMonth();
  const day = d.getDate();
  const refStart = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate());
  let best = new Date(refStart.getFullYear() - 1, month, day);
  for (const yearOffset of [0, 1]) {
    const candidate = new Date(refStart.getFullYear() + yearOffset, month, day);
    if (Math.abs(candidate.getTime() - refStart.getTime()) < Math.abs(best.getTime() - refStart.getTime())) {
      best = candidate;
    }
  }
  return Math.round((best.getTime() - refStart.getTime()) / 86400000);
}

/** Whether `birthday` (a date string whose year is never read) falls
 * within BIRTHDAY_NOTE_WINDOW_DAYS of `referenceDate` either way — shared
 * by the appointment form's note and the 🎂 shown on an event in every
 * calendar view, so both use the same window. */
function isBirthdayNear(birthday: string | null | undefined, referenceDate: Date | null): boolean {
  if (!birthday || !referenceDate) return false;
  const diff = daysToNearestAnnualDate(birthday, referenceDate);
  return diff >= -BIRTHDAY_NOTE_WINDOW_DAYS && diff <= BIRTHDAY_NOTE_WINDOW_DAYS;
}

/** Start times for each occurrence of a repeating series, `count` long
 * (including the first one). Weekly-ish frequencies step by whole weeks;
 * "monthly" steps by calendar months (same date each month, so it can land
 * on different weekdays — same behavior most calendar apps use). */
function computeRepeatStarts(firstStart: Date, frequency: RepeatFrequency, count: number): Date[] {
  const weeksPerStep: Record<Exclude<RepeatFrequency, "monthly">, number> = {
    weekly: 1,
    biweekly: 2,
    every3: 3,
    every4: 4,
    every5: 5,
    every6: 6,
    every7: 7,
    every8: 8,
  };
  const dates: Date[] = [];
  for (let i = 0; i < count; i++) {
    const d = new Date(firstStart);
    if (frequency === "monthly") {
      d.setMonth(d.getMonth() + i);
    } else {
      d.setDate(d.getDate() + 7 * weeksPerStep[frequency] * i);
    }
    dates.push(d);
  }
  return dates;
}

// Modals can nest (e.g. the customer-history preview opened from within the
// new-appointment form). Escape should only close the topmost one — this
// stack tracks which Modal instance was opened most recently so the others
// ignore the keypress instead of all closing at once.
const openModalStack: symbol[] = [];

function Modal({
  title,
  onClose,
  children,
  className,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  className?: string;
}) {
  const modalId = useRef(Symbol("modal")).current;

  useEffect(() => {
    openModalStack.push(modalId);
    return () => {
      const index = openModalStack.indexOf(modalId);
      if (index !== -1) openModalStack.splice(index, 1);
    };
  }, [modalId]);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      const isTopmost = openModalStack[openModalStack.length - 1] === modalId;
      if (e.key === "Escape" && isTopmost) onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, modalId]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className={className ? `modal-box ${className}` : "modal-box"}
        onClick={(e) => e.stopPropagation()}
        // Safety net: a drop that lands slightly outside a row's exact
        // bounds would otherwise fall through to the browser's default
        // drag-and-drop handling, which can scroll/jump the page around.
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => e.preventDefault()}
      >
        <div className="modal-header">
          <h3 style={{ margin: 0 }}>{title}</h3>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function CalendarPageInner() {
  const router = useRouter();
  // Renamed on destructure — `staff` elsewhere on this page is the full
  // staff list (for the Staff dropdown etc.), not the logged-in person.
  const { isKiosk, isAdmin, staff: loggedInStaff } = useCurrentStaff();
  const [events, setEvents] = useState<EventInput[]>([]);
  const [blockedTimes, setBlockedTimes] = useState<BlockedTime[]>([]);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [weeklyShifts, setWeeklyShifts] = useState<WeeklyShift[]>([]);
  const [overrides, setOverrides] = useState<ShiftOverride[]>([]);
  // Which kinds of customer email are switched on — set on the Admin page.
  // Defaults to everything on so the app behaves as before while this is
  // still loading; loadReferenceData() replaces it with the real values.
  const [emailSettings, setEmailSettings] = useState<EmailSettings>({
    id: 1,
    send_confirmation: true,
    send_cancelled: true,
    send_moved: true,
    send_reminder: true,
    send_thank_you: true,
    send_no_show: true,
    updated_at: "",
  });
  const [error, setError] = useState<string | null>(null);
  // Set to whichever kind of action a kiosk device is waiting on a PIN to
  // confirm. On a kiosk there's no personal login, so every write — right
  // down to dragging an appointment to a new slot or blocking out time —
  // has to be confirmed by a real staff member's PIN before it's saved.
  const [pinFor, setPinFor] = useState<
    | "save"
    | "save_repeat_change"
    | "delete"
    | "cancel"
    | "no_show"
    | "mark_booked"
    | "checkout"
    | "undo_checkout"
    | "drag"
    | "resize"
    | "block_save"
    | "block_delete"
    | "add_customer"
    | null
  >(null);
  // Stashed drag/resize info while a confirm step or kiosk PIN is pending —
  // needed either to commit the write once confirmed, or to call .revert()
  // and snap the event back to where it was if cancelled.
  const [pendingDropInfo, setPendingDropInfo] = useState<EventDropArg | null>(null);
  const [pendingResizeInfo, setPendingResizeInfo] = useState<EventResizeDoneArg | null>(null);
  // In-app confirm dialogs for drag/resize, replacing window.confirm() — on
  // iPad/mobile Safari, confirm() called from a touch-drag release can
  // silently return false without ever showing, which looked like "dragging
  // sometimes just snaps back with no confirmation at all".
  const [dragConfirmMessage, setDragConfirmMessage] = useState<string | null>(null);
  const [resizeConfirmMessage, setResizeConfirmMessage] = useState<string | null>(null);

  // Shown after booking a repeat appointment, once the new occurrences are
  // saved — every later occurrence (not just the first) against that staff
  // member's other existing bookings, so a clash six months from now isn't
  // only discovered when someone happens to scroll the calendar that far.
  // Informational only (the booking already went through) — see
  // findRepeatClashes below.
  type RepeatClash = {
    occurrenceStart: string; // ISO
    occurrenceEnd: string; // ISO
    withCustomerName: string;
    withStart: string; // ISO
    withEnd: string; // ISO
  };
  const [repeatClashes, setRepeatClashes] = useState<RepeatClash[] | null>(null);

  // Zoom level (grid minutes per slot) and the current month/week/day view,
  // remembered per browser. Rendering of the calendar is held back (via
  // `prefsReady`) until these are read from localStorage, so it opens
  // directly in the remembered zoom/view instead of flashing the default
  // first. `currentDate` is the anchor date for whichever view is showing —
  // it always starts on today (see the Calendar's "focus on today" note
  // below) and moves only via the Prev/Next/Today controls.
  const [zoomMinutes, setZoomMinutes] = useState(DEFAULT_ZOOM_MINUTES);

  // Used only to decide which appointments have already finished (and so
  // show greyed out) — refreshed every few minutes rather than on every
  // render, since exact-to-the-second precision doesn't matter here.
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 5 * 60 * 1000);
    return () => clearInterval(timer);
  }, []);
  const [viewMode, setViewMode] = useState<ViewMode>(DEFAULT_VIEW_MODE);
  const [currentDate, setCurrentDate] = useState<Date>(() => new Date());
  const [prefsReady, setPrefsReady] = useState(false);
  const calendarRef = useRef<FullCalendar>(null);

  useEffect(() => {
    const storedZoom = Number(localStorage.getItem(ZOOM_STORAGE_KEY));
    if (ZOOM_LEVELS.includes(storedZoom)) setZoomMinutes(storedZoom);

    setViewMode(normalizeStoredView(localStorage.getItem(VIEW_STORAGE_KEY)));

    setPrefsReady(true);
  }, []);

  // Keep FullCalendar (month/day views) pointed at `currentDate` whenever it
  // changes via the Prev/Next/Today controls below. Switching between month
  // and day re-mounts <FullCalendar> (it's keyed on viewMode), which picks up
  // currentDate as its initialDate; this effect handles same-view moves.
  useEffect(() => {
    if (viewMode === "week") return;
    calendarRef.current?.getApi().gotoDate(currentDate);
  }, [currentDate, viewMode]);

  function changeView(mode: ViewMode) {
    setViewMode(mode);
    localStorage.setItem(VIEW_STORAGE_KEY, mode);
  }

  function shiftCurrentDate(direction: 1 | -1) {
    setCurrentDate((d) => {
      const next = new Date(d);
      if (viewMode === "month") next.setMonth(next.getMonth() + direction);
      else if (viewMode === "week") next.setDate(next.getDate() + direction * 7);
      else next.setDate(next.getDate() + direction);
      return next;
    });
  }

  // A left/right swipe over the calendar moves to the next/previous
  // day/week/month (whichever the current view navigates by — the same
  // step shiftCurrentDate already uses for the ‹ › buttons), instead of
  // scrolling the view sideways. touchAction: "pan-y" on the calendar's
  // container (further below) disables the browser's own horizontal-pan
  // handling there, so this is the only thing a sideways drag does — a
  // vertical scroll (reading the day's time slots, say) is untouched.
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const SWIPE_MIN_DISTANCE = 50;

  function handleCalendarTouchStart(e: TouchEvent) {
    // Drawing a blocked time is itself a touch drag (see blockSelectMode) —
    // don't also arm the swipe-to-change-day gesture for the same touch.
    if (blockSelectMode) return;
    const t = e.touches[0];
    touchStartRef.current = { x: t.clientX, y: t.clientY };
  }

  function handleCalendarTouchEnd(e: TouchEvent) {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start) return;

    const t = e.changedTouches[0];
    const deltaX = t.clientX - start.x;
    const deltaY = t.clientY - start.y;

    if (Math.abs(deltaX) >= SWIPE_MIN_DISTANCE && Math.abs(deltaX) > Math.abs(deltaY) * 1.5) {
      shiftCurrentDate(deltaX < 0 ? 1 : -1);
    }
  }

  function goToday() {
    setCurrentDate(new Date());
  }

  // Jump straight to a chosen date (from the date picker), instead of
  // clicking Prev/Next repeatedly.
  function goToDate(value: string) {
    if (!value) return;
    // value is "YYYY-MM-DD" from <input type="date">; parse as local, not UTC.
    const [y, m, d] = value.split("-").map(Number);
    if (!y || !m || !d) return;
    setCurrentDate(new Date(y, m - 1, d));
  }

  // The 📅 button opens this hidden date input's native picker, rather than
  // showing the input itself — the date is already shown once, in the view
  // title right beside it, so there's no need to show it a second time here.
  const dateInputRef = useRef<HTMLInputElement>(null);

  function openDatePicker() {
    const el = dateInputRef.current;
    if (!el) return;
    const withPicker = el as HTMLInputElement & { showPicker?: () => void };
    if (typeof withPicker.showPicker === "function") {
      withPicker.showPicker();
    } else {
      el.click();
    }
  }

  function viewTitle(): string {
    if (viewMode === "month") {
      return currentDate.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
    }
    if (viewMode === "day") {
      return currentDate.toLocaleDateString("en-GB", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
      });
    }
    const weekStart = startOfWeek(currentDate);
    const weekEnd = addDays(weekStart, 6);
    const startLabel = weekStart.toLocaleDateString("en-GB", {
      day: "numeric",
      month: weekStart.getMonth() === weekEnd.getMonth() ? undefined : "short",
    });
    const endLabel = weekEnd.toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
    return `${startLabel} – ${endLabel}`;
  }

  function zoomIn() {
    const index = ZOOM_LEVELS.indexOf(zoomMinutes);
    const next = ZOOM_LEVELS[Math.min(index + 1, ZOOM_LEVELS.length - 1)];
    setZoomMinutes(next);
    localStorage.setItem(ZOOM_STORAGE_KEY, String(next));
  }

  function zoomOut() {
    const index = ZOOM_LEVELS.indexOf(zoomMinutes);
    const next = ZOOM_LEVELS[Math.max(index - 1, 0)];
    setZoomMinutes(next);
    localStorage.setItem(ZOOM_STORAGE_KEY, String(next));
  }

  const slotDuration = `00:${String(zoomMinutes).padStart(2, "0")}:00`;
  const slotLabelInterval = zoomMinutes >= 30 ? `00:${zoomMinutes}:00` : "00:30:00";

  // Form state, shared between "new appointment" and "edit appointment" modals.
  // serviceIds is ORDERED — the order the user arranges them in is the order
  // they're stored and shown in on the calendar.
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  // "booked" for a brand-new appointment; reflects the real row's status
  // once an existing one is opened for editing. Drives which of the
  // Cancel/No-show/Delete buttons show.
  const [editingStatus, setEditingStatus] = useState<AppointmentStatus>("booked");
  // Who cancelled/marked-no-show this appointment (and when), and who last
  // rescheduled it (and when) — shown read-only in the edit form so staff
  // can see who did it, kiosk PIN confirmations included.
  const [editingStatusChangedByName, setEditingStatusChangedByName] = useState<string | null>(null);
  const [editingStatusChangedAt, setEditingStatusChangedAt] = useState<string | null>(null);
  const [editingRescheduledByName, setEditingRescheduledByName] = useState<string | null>(null);
  const [editingRescheduledAt, setEditingRescheduledAt] = useState<string | null>(null);
  // Whether/how this appointment has been checked out (paid) — null until
  // handleCheckout records a payment method. Drives the Check
  // out/Undo checkout buttons and the "Checked out (Cash) by X on Y" line.
  const [editingCheckedOutAt, setEditingCheckedOutAt] = useState<string | null>(null);
  const [editingPaymentMethod, setEditingPaymentMethod] = useState<PaymentMethod | null>(null);
  const [editingCheckedOutByName, setEditingCheckedOutByName] = useState<string | null>(null);
  // Open while the customer has been told to check out but hasn't said
  // cash or bank transfer yet.
  const [checkoutChoiceOpen, setCheckoutChoiceOpen] = useState(false);
  // Stashed payment method while a kiosk PIN confirmation is pending.
  const [pendingCheckoutMethod, setPendingCheckoutMethod] = useState<PaymentMethod | null>(null);
  const [staffId, setStaffId] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [selectedCustomerName, setSelectedCustomerName] = useState("");
  const [selectedCustomerPhone, setSelectedCustomerPhone] = useState("");
  const [selectedCustomerEmail, setSelectedCustomerEmail] = useState("");
  // Whether the selected customer has asked not to be contacted — checked
  // before every confirmation/moved/cancelled/no-show email prompt below,
  // same as the scheduled reminder/thank-you/SMS jobs already check it.
  const [selectedCustomerOptOut, setSelectedCustomerOptOut] = useState(false);
  // When they were last patch tested (for lash/brow tint, lift or
  // extension services) — null if never recorded. Checked before saving a
  // booking that includes one of those services (see patchTestWarning).
  const [selectedCustomerPatchTestAt, setSelectedCustomerPatchTestAt] = useState<string | null>(null);
  // Their birthday — only the month/day are ever read from this (see
  // birthdayNote below); whatever year happens to be stored is ignored.
  const [selectedCustomerBirthday, setSelectedCustomerBirthday] = useState<string | null>(null);
  // The appointment's start/end at the moment the edit form was opened —
  // compared against the (possibly edited) start/end on save so we only
  // offer to email the customer about a reschedule when the time actually
  // changed, not on every edit.
  const [editingOriginalStart, setEditingOriginalStart] = useState("");
  const [editingOriginalEnd, setEditingOriginalEnd] = useState("");
  // The service ids selected when the edit form was opened — compared
  // against the (possibly edited) serviceIds on save so the "what's
  // changed" email can call out a service swap, and so swapping in a
  // longer/shorter service (which moves the auto-set end time without
  // touching the start time) isn't mistaken for a reschedule.
  const [editingOriginalServiceIds, setEditingOriginalServiceIds] = useState<string[]>([]);
  const [customerSearch, setCustomerSearch] = useState("");
  // Customer search results come straight from the database as the user
  // types — there are thousands of customers, far too many to load and
  // filter in the browser (that was also why some customers appeared to be
  // "missing": the old full-list query was silently capped at 1,000 rows).
  const [customerSearchResults, setCustomerSearchResults] = useState<Customer[]>([]);
  const [customerSearchLoading, setCustomerSearchLoading] = useState(false);
  // The "add as a new customer" popup, opened from a no-match customer
  // search — lets phone/email/notes be filled in on the spot instead of only
  // a name, without leaving the appointment form.
  const [addCustomerOpen, setAddCustomerOpen] = useState(false);
  const [newCustomerFirst, setNewCustomerFirst] = useState("");
  const [newCustomerLast, setNewCustomerLast] = useState("");
  const [newCustomerPhone, setNewCustomerPhone] = useState("");
  const [newCustomerEmail, setNewCustomerEmail] = useState("");
  const [newCustomerNotes, setNewCustomerNotes] = useState("");

  // The customer's upcoming-appointments popup — opened by clicking their
  // name in the appointment form.
  const [customerHistoryOpen, setCustomerHistoryOpen] = useState(false);
  const [customerHistoryLoading, setCustomerHistoryLoading] = useState(false);
  const [customerHistoryError, setCustomerHistoryError] = useState<string | null>(null);
  const [customerHistoryAppointments, setCustomerHistoryAppointments] = useState<
    {
      id: string;
      start_time: string;
      staffName: string | null;
      serviceNames: string[];
      recurrenceId: string | null;
    }[]
  >([]);
  const [serviceIds, setServiceIds] = useState<string[]>([]);
  // A stable, random key per booked instance in serviceIds (same length,
  // same order, generated once when that instance is added) — independent
  // of position, unlike serviceIds[i] itself. selectedServiceSlots below
  // uses these as React/drag-reorder keys instead of the index-based key
  // it used before, which changed for every row on every reorder (since it
  // was derived from each item's position) and made React tear down and
  // remount every row below the change — losing scroll position in the
  // process. Always kept the same length as serviceIds; see setServiceIds
  // call sites for where it's updated alongside it.
  const [serviceKeys, setServiceKeys] = useState<string[]>([]);
  const [serviceSearch, setServiceSearch] = useState("");
  // Only show the suggestions/search-results dropdown while the services
  // field actually has focus — not as soon as the form opens. The blur is
  // delayed slightly so a click on a result (which blurs the input first)
  // still registers before the list disappears.
  const [serviceFieldFocused, setServiceFieldFocused] = useState(false);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");

  // Repeat options. For a NEW appointment (or an existing one that isn't
  // part of a series yet), these drive the "Repeat this appointment"
  // checkbox — turning it on while editing a plain appointment makes that
  // appointment the first occurrence of a brand new series. For an
  // appointment that's already part of a series, the same fields double as
  // the "Change repeat settings" controls (see changeRepeatSettings below):
  // changing them there regenerates every later occurrence on the new
  // schedule. editingRecurrence* reflects whether the occurrence being
  // edited is part of a series at all, so saving/cancelling it can offer to
  // apply the same change to its later occurrences too.
  const [repeatEnabled, setRepeatEnabled] = useState(false);
  const [repeatFrequency, setRepeatFrequency] = useState<RepeatFrequency>("weekly");
  const [repeatEndMode, setRepeatEndMode] = useState<"count" | "noEnd">("noEnd");
  const [repeatCount, setRepeatCount] = useState(4);
  const [editingRecurrenceId, setEditingRecurrenceId] = useState<string | null>(null);
  const [editingRecurrenceLabel, setEditingRecurrenceLabel] = useState<string | null>(null);
  // Whether the "Change repeat settings" fields are expanded for an
  // appointment that's already part of a series.
  const [changeRepeatSettings, setChangeRepeatSettings] = useState(false);

  // Deleting an appointment that's part of a series asks whether to delete
  // just this occurrence or the whole series, instead of a plain confirm().
  const [deleteChoiceOpen, setDeleteChoiceOpen] = useState(false);
  const [pendingDeleteScope, setPendingDeleteScope] = useState<"one" | "following" | "series">("one");

  // Saving or cancelling an occurrence that's part of a series asks the
  // same way: just this one, or this one plus every later occurrence in
  // the series (each later occurrence keeps its own date — only the
  // time-of-day, staff and services carry across for "following"; already-
  // past occurrences are never touched).
  const [editScopeOpen, setEditScopeOpen] = useState(false);
  const [cancelScopeOpen, setCancelScopeOpen] = useState(false);
  const [pendingEditScope, setPendingEditScope] = useState<RecurrenceScope>("one");
  const [pendingCancelScope, setPendingCancelScope] = useState<RecurrenceScope>("one");

  // Blocked-time form state — a separate, much simpler modal from the
  // appointment one above: just who (optional), when, and a free-text label
  // shown as a grey box on the calendar instead of a booking.
  const [blockFormOpen, setBlockFormOpen] = useState(false);
  const [editingBlockId, setEditingBlockId] = useState<string | null>(null);
  const [blockStaffId, setBlockStaffId] = useState("");
  const [blockLabel, setBlockLabel] = useState("");
  const [blockStart, setBlockStart] = useState("");
  const [blockEnd, setBlockEnd] = useState("");
  // Day-view-only: when on, the next click-and-drag on a staff's column
  // creates a blocked time spanning exactly the dragged range, in that
  // staff's lane, instead of the calendar's normal click-to-book behaviour.
  // Turns itself off again once a drag is used (or cancelled) — see
  // handleBlockTimeSelect below.
  const [blockSelectMode, setBlockSelectMode] = useState(false);
  const [focusLabelOnOpen, setFocusLabelOnOpen] = useState(false);
  const blockLabelInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (blockFormOpen && focusLabelOnOpen) {
      blockLabelInputRef.current?.focus();
      setFocusLabelOnOpen(false);
    }
  }, [blockFormOpen, focusLabelOnOpen]);

  // Block-select mode only makes sense in Day view's per-staff columns —
  // drop it if the view changes away from Day for any reason.
  useEffect(() => {
    if (viewMode !== "day") setBlockSelectMode(false);
  }, [viewMode]);

  async function loadReferenceData() {
    const [s, sv, w, o, es] = await Promise.all([
      // Order drives the Day view's columns (left to right) and the Week
      // view's rows (top to bottom) — set by dragging on the Staff page.
      supabase.from("staff").select("*").order("position"),
      supabase.from("services").select("*").order("position", { ascending: true }),
      supabase.from("staff_weekly_shifts").select("*"),
      supabase.from("staff_shift_overrides").select("*"),
      supabase.from("email_settings").select("*").eq("id", 1).maybeSingle(),
    ]);
    setStaff(s.data ?? []);
    setServices(sv.data ?? []);
    setWeeklyShifts(w.data ?? []);
    setOverrides(o.data ?? []);
    if (es.data) setEmailSettings(es.data as EmailSettings);
  }

  async function loadAppointments() {
    // Cancelled appointments drop off the calendar entirely (but are kept,
    // same as ever, in the customer's own history on the Customers page —
    // that's a separate query against this same table, unaffected by this
    // filter). A no-show still shows here, badged, since that's still
    // something that happened in that slot on the day.
    //
    // This fetches the whole table (no date window — the calendar's own
    // views, the customer-history lookup, and the recurrence tools all
    // expect every row to be here), but Supabase's REST API caps any single
    // request at 1000 rows and otherwise returns an arbitrary subset of
    // them — so past 1000 appointments, a request with no .range() can
    // simply drop rows, including a brand new booking, with no error at
    // all. Paging through with .range() until a page comes back short
    // keeps this correct at any table size.
    const PAGE_SIZE = 1000;
    const rows: AppointmentRow[] = [];
    for (let from = 0; ; from += PAGE_SIZE) {
      const { data, error } = await supabase
        .from("appointments")
        .select(
          "id, staff_id, customer_id, start_time, end_time, notes, recurrence_id, recurrence_rule, status, staff:staff_id(full_name), status_changed_at, status_changed_staff:staff!status_changed_by(full_name), rescheduled_at, rescheduled_staff:staff!rescheduled_by(full_name), checked_out_at, payment_method, checked_out_staff:staff!checked_out_by_staff_id(full_name), customers:customer_id(first_name,last_name,phone,email,contact_opt_out,patch_test_at,birthday), appointment_services(service_id, position, services:service_id(name,category,duration_minutes,price))"
        )
        .neq("status", "cancelled")
        .order("start_time", { ascending: true })
        .range(from, from + PAGE_SIZE - 1);

      if (error) {
        setError(error.message);
        return;
      }

      const page = (data ?? []) as unknown as AppointmentRow[];
      rows.push(...page);
      if (page.length < PAGE_SIZE) break;
    }

    setEvents(
      rows.map((row) => {
        // Each booking keeps its own free-form service order (set by
        // dragging in the booking form), independent of category.
        const links = [...(row.appointment_services ?? [])].sort(
          (a, b) => (a.position ?? 0) - (b.position ?? 0)
        );
        const orderedServices: ServiceRef[] = links
          .filter((l) => l.services)
          .map((l) => ({
            id: l.service_id,
            name: l.services!.name,
            category: l.services!.category,
            price: l.services!.price,
          }));
        const serviceIdList = orderedServices.map((s) => s.id);
        // The whole event's accent color follows the FIRST service in the
        // list, but each service also gets its own colored tag in the
        // event body (see renderEventContent) so every service's own color
        // shows, not just one.
        const primaryCategory = orderedServices[0]?.category ?? null;
        // null (not 0) when none of the services have a price set, so the
        // calendar doesn't show a misleading "£0.00" for them.
        const totalPrice = orderedServices.some((s) => s.price != null)
          ? orderedServices.reduce((sum, s) => sum + (s.price ?? 0), 0)
          : null;

        const custName = row.customers ? customerFullName(row.customers) : "";

        return {
          id: row.id,
          title: [custName, summarizeServiceNames(orderedServices.map((s) => s.name))]
            .filter(Boolean)
            .join(" — "),
          start: row.start_time,
          end: row.end_time,
          // Used only by the Day view's per-staff resource columns — ignored
          // by the Month view and the custom Week grid.
          resourceId: row.staff_id ?? "unassigned",
          backgroundColor: "#ffffff",
          borderColor: getCategoryColor(primaryCategory),
          textColor: "#1a1a1a",
          // A cancelled or no-show appointment stays on the calendar (see
          // eventClassNames/renderEventContent for how it's shown) but
          // shouldn't be draggable/resizable as if it were still active.
          editable: row.status === "booked",
          extendedProps: {
            staffId: row.staff_id,
            customerId: row.customer_id,
            serviceIds: serviceIdList,
            notes: row.notes,
            customerName: custName,
            customerPhone: row.customers?.phone ?? null,
            customerEmail: row.customers?.email ?? null,
            contactOptOut: row.customers?.contact_opt_out ?? false,
            patchTestAt: row.customers?.patch_test_at ?? null,
            birthday: row.customers?.birthday ?? null,
            services: orderedServices,
            totalPrice,
            staffName: row.staff?.full_name ?? "",
            recurrenceId: row.recurrence_id,
            recurrenceRule: row.recurrence_rule,
            status: row.status,
            statusChangedAt: row.status_changed_at,
            statusChangedByName: row.status_changed_staff?.full_name ?? null,
            rescheduledAt: row.rescheduled_at,
            rescheduledByName: row.rescheduled_staff?.full_name ?? null,
            checkedOutAt: row.checked_out_at,
            paymentMethod: row.payment_method,
            checkedOutByName: row.checked_out_staff?.full_name ?? null,
          },
        };
      })
    );
  }

  async function loadBlockedTimes() {
    const { data, error } = await supabase.from("blocked_times").select("*");
    if (error) {
      setError(error.message);
      return;
    }
    setBlockedTimes((data ?? []) as BlockedTime[]);
  }

  // Opens the "next 5 appointments" popup for whichever customer is
  // currently selected in the appointment form — excludes the appointment
  // being edited (if any), so it shows what else is coming up for them.
  async function openCustomerHistory() {
    if (!customerId) return;
    setCustomerHistoryOpen(true);
    setCustomerHistoryLoading(true);
    setCustomerHistoryError(null);

    const { data, error } = await supabase
      .from("appointments")
      .select(
        "id, start_time, recurrence_id, staff:staff_id(full_name), appointment_services(position, services:service_id(name))"
      )
      .eq("customer_id", customerId)
      .eq("status", "booked")
      .gte("start_time", new Date().toISOString())
      .order("start_time", { ascending: true })
      .limit(editingId ? 6 : 5);
    setCustomerHistoryLoading(false);

    if (error) {
      setCustomerHistoryError(error.message);
      return;
    }

    type HistoryRow = {
      id: string;
      start_time: string;
      recurrence_id: string | null;
      staff: { full_name: string } | null;
      appointment_services: {
        position: number | null;
        services: { name: string } | null;
      }[];
    };

    const rows = ((data ?? []) as unknown as HistoryRow[])
      .filter((row) => row.id !== editingId)
      .slice(0, 5)
      .map((row) => ({
        id: row.id,
        start_time: row.start_time,
        staffName: row.staff?.full_name ?? null,
        serviceNames: [...(row.appointment_services ?? [])]
          .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
          .map((link) => link.services?.name)
          .filter((name): name is string => !!name),
        recurrenceId: row.recurrence_id,
      }));

    setCustomerHistoryAppointments(rows);
  }

  // Blocked times are kept separate from `events` (appointments only) and
  // merged into `allEvents` below — a grey, non-bookable (for customers —
  // still draggable/resizable by staff, same as an appointment) slot with a
  // free-text label instead of a customer/service booking.
  const blockedTimeEvents = useMemo<EventInput[]>(
    () =>
      blockedTimes.map((b) => ({
        id: `blocked-${b.id}`,
        title: b.label || "Blocked",
        start: b.start_time,
        end: b.end_time,
        resourceId: b.staff_id ?? "unassigned",
        backgroundColor: "#e4e4e4",
        borderColor: "#aaaaaa",
        textColor: "#555555",
        extendedProps: {
          isBlocked: true,
          blockedId: b.id,
          staffId: b.staff_id,
          label: b.label,
        },
      })),
    [blockedTimes]
  );

  const allEvents = useMemo(() => [...events, ...blockedTimeEvents], [events, blockedTimeEvents]);

  useEffect(() => {
    loadReferenceData();
    loadAppointments();
    loadBlockedTimes();
  }, []);

  // Deep link from the Customers page: "?appt=<id>" jumps the calendar to
  // that appointment's date and opens its edit form, as if it had just been
  // clicked here. `events` only gets populated once loadAppointments()'s
  // fetch resolves, so this keeps checking as `events` changes until the
  // appointment shows up. The query param is then dropped so a later reload
  // of `events` (e.g. after saving a change) doesn't reopen the form again.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const apptId = new URLSearchParams(window.location.search).get("appt");
    if (!apptId) return;

    const ev = events.find((e) => e.id === apptId);
    if (!ev) return;

    const evStart = ev.start ? new Date(ev.start as string) : null;
    setCurrentDate(evStart ?? new Date());
    setViewMode("day");
    openEditFormFromEvent({
      id: ev.id as string,
      start: evStart,
      end: ev.end ? new Date(ev.end as string) : null,
      extendedProps: ev.extendedProps,
    });

    router.replace("/calendar");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events]);

  // Search the database for matching customers as the user types (debounced),
  // rather than filtering a client-side list — there are thousands of
  // customers, so loading them all isn't practical.
  useEffect(() => {
    const term = customerSearch.trim();
    if (term.length < 2) {
      setCustomerSearchResults([]);
      setCustomerSearchLoading(false);
      return;
    }

    setCustomerSearchLoading(true);
    const timer = setTimeout(async () => {
      const esc = (s: string) => `%${s.replace(/[%_]/g, "\\$&")}%`;
      const escapedTerm = esc(term);

      // Plain per-field matching handles a single word (or an exact email
      // or phone) fine, but "Jane Smith" won't match first_name OR
      // last_name on its own — neither column holds the full string. Also
      // check first+last (in either order) across the two words, so a
      // full-name search actually finds the person.
      const orParts = [
        `first_name.ilike.${escapedTerm}`,
        `last_name.ilike.${escapedTerm}`,
        `email.ilike.${escapedTerm}`,
        `phone.ilike.${escapedTerm}`,
      ];
      const words = term.split(/\s+/).filter(Boolean);
      if (words.length > 1) {
        const first = esc(words[0]);
        const rest = esc(words.slice(1).join(" "));
        orParts.push(`and(first_name.ilike.${first},last_name.ilike.${rest})`);
        orParts.push(`and(first_name.ilike.${rest},last_name.ilike.${first})`);
      }

      const { data } = await supabase
        .from("customers")
        .select("*")
        .or(orParts.join(","))
        .order("first_name")
        .limit(20);
      setCustomerSearchResults(data ?? []);
      setCustomerSearchLoading(false);
    }, 300);

    return () => clearTimeout(timer);
  }, [customerSearch]);

  // A search with no matches is most often a genuinely new customer — open a
  // small popup to create them on the spot (name, phone, email, notes)
  // rather than sending the person over to the Customers page and back.
  // "Firstname Lastname" is assumed for the starting name: everything up to
  // the first space becomes the first name, the rest (if any) the last name
  // — both stay editable in the popup before it's saved.
  function handleAddCustomerFromSearch() {
    const term = customerSearch.trim();
    const [first, ...rest] = term.split(/\s+/);
    setNewCustomerFirst(first ?? "");
    setNewCustomerLast(rest.join(" "));
    setNewCustomerPhone("");
    setNewCustomerEmail("");
    setNewCustomerNotes("");
    setAddCustomerOpen(true);
  }

  function closeAddCustomerPopup() {
    setAddCustomerOpen(false);
  }

  function handleAddCustomerSubmit(e: FormEvent) {
    e.preventDefault();
    if (!newCustomerFirst.trim()) {
      setError("First name is required.");
      return;
    }
    setError(null);

    if (isKiosk) {
      setPinFor("add_customer");
      return;
    }
    performAddCustomer();
  }

  async function performAddCustomer(confirmedBy?: Staff) {
    setPinFor(null);

    const payload = {
      first_name: toProperCase(newCustomerFirst.trim()),
      last_name: newCustomerLast.trim() ? toProperCase(newCustomerLast.trim()) : null,
      phone: newCustomerPhone.trim() || null,
      email: newCustomerEmail.trim() || null,
      notes: newCustomerNotes.trim() || null,
    };

    const { data, error: insertError } = await supabase
      .from("customers")
      .insert(payload)
      .select("*")
      .single();

    if (insertError) {
      setError(insertError.message);
      return;
    }

    if (confirmedBy) {
      await logKioskAction({ staffId: confirmedBy.id, action: "customer_create", recordId: data.id });
    }

    const created = data as Customer;
    setCustomerId(created.id);
    setSelectedCustomerName(customerFullName(created));
    setSelectedCustomerPhone(created.phone ?? "");
    setSelectedCustomerEmail(created.email ?? "");
    setSelectedCustomerOptOut(created.contact_opt_out);
    setSelectedCustomerPatchTestAt(created.patch_test_at);
    setSelectedCustomerBirthday(created.birthday);
    setCustomerSearch("");
    setCustomerSearchResults([]);
    setAddCustomerOpen(false);
  }

  function totalDurationFor(ids: string[]): number {
    return ids.reduce((sum, id) => {
      const svc = services.find((s) => s.id === id);
      return sum + (svc?.duration_minutes ?? 0);
    }, 0);
  }

  function recomputeEnd(ids: string[], startValue: string) {
    const total = totalDurationFor(ids);
    if (startValue && total > 0) {
      setEnd(addMinutesToLocalValue(startValue, total));
    }
  }

  function resetForm() {
    setEditingId(null);
    setEditingStatus("booked");
    setEditingStatusChangedByName(null);
    setEditingStatusChangedAt(null);
    setEditingRescheduledByName(null);
    setEditingRescheduledAt(null);
    setEditingCheckedOutAt(null);
    setEditingPaymentMethod(null);
    setEditingCheckedOutByName(null);
    setStaffId("");
    setCustomerId("");
    setSelectedCustomerName("");
    setSelectedCustomerPhone("");
    setSelectedCustomerEmail("");
    setSelectedCustomerOptOut(false);
    setSelectedCustomerPatchTestAt(null);
    setSelectedCustomerBirthday(null);
    setEditingOriginalStart("");
    setEditingOriginalEnd("");
    setEditingOriginalServiceIds([]);
    setCustomerSearch("");
    setCustomerSearchResults([]);
    setServiceIds([]);
    setServiceKeys([]);
    setServiceSearch("");
    setStart("");
    setEnd("");
    setError(null);
    setRepeatEnabled(false);
    setRepeatFrequency("weekly");
    setRepeatEndMode("noEnd");
    setRepeatCount(4);
    setEditingRecurrenceId(null);
    setEditingRecurrenceLabel(null);
    setChangeRepeatSettings(false);
  }

  function closeForm() {
    setFormOpen(false);
    resetForm();
  }

  function openNewForm(initialStart?: Date, initialStaffId?: string) {
    resetForm();
    if (initialStart) {
      const startValue = toLocalInputValue(initialStart);
      setStart(startValue);
      setEnd(addMinutesToLocalValue(startValue, 30)); // sensible default until services are added
    }
    if (initialStaffId) setStaffId(initialStaffId);
    setFormOpen(true);
  }

  // Shared by both ways of opening an existing appointment: clicking a
  // FullCalendar event (Month/Day views) or clicking an entry in the custom
  // Week grid, which isn't a FullCalendar event at all.
  function openEditFormFromEvent(ev: {
    id: string;
    start: Date | null;
    end: Date | null;
    extendedProps: unknown;
  }) {
    const props = ev.extendedProps as {
      staffId: string | null;
      customerId: string | null;
      customerName?: string;
      customerPhone?: string | null;
      customerEmail?: string | null;
      contactOptOut?: boolean;
      patchTestAt?: string | null;
      birthday?: string | null;
      serviceIds: string[];
      recurrenceId?: string | null;
      recurrenceRule?: string | null;
      status?: AppointmentStatus;
      statusChangedAt?: string | null;
      statusChangedByName?: string | null;
      rescheduledAt?: string | null;
      rescheduledByName?: string | null;
      checkedOutAt?: string | null;
      paymentMethod?: PaymentMethod | null;
      checkedOutByName?: string | null;
    };

    setEditingId(ev.id);
    setEditingStatus(props.status ?? "booked");
    setEditingStatusChangedByName(props.statusChangedByName ?? null);
    setEditingStatusChangedAt(props.statusChangedAt ?? null);
    setEditingRescheduledByName(props.rescheduledByName ?? null);
    setEditingRescheduledAt(props.rescheduledAt ?? null);
    setEditingCheckedOutAt(props.checkedOutAt ?? null);
    setEditingPaymentMethod(props.paymentMethod ?? null);
    setEditingCheckedOutByName(props.checkedOutByName ?? null);
    setStaffId(props.staffId ?? "");
    setCustomerId(props.customerId ?? "");
    setSelectedCustomerName(props.customerName ?? "");
    setSelectedCustomerPhone(props.customerPhone ?? "");
    setSelectedCustomerEmail(props.customerEmail ?? "");
    setSelectedCustomerOptOut(props.contactOptOut ?? false);
    setSelectedCustomerPatchTestAt(props.patchTestAt ?? null);
    setSelectedCustomerBirthday(props.birthday ?? null);
    setCustomerSearch("");
    setCustomerSearchResults([]);
    setServiceIds(props.serviceIds ?? []);
    setEditingOriginalServiceIds(props.serviceIds ?? []);
    setServiceKeys((props.serviceIds ?? []).map(() => crypto.randomUUID()));
    setServiceSearch("");
    setStart(ev.start ? toLocalInputValue(ev.start) : "");
    setEnd(ev.end ? toLocalInputValue(ev.end) : "");
    setEditingOriginalStart(ev.start ? ev.start.toISOString() : "");
    setEditingOriginalEnd(ev.end ? ev.end.toISOString() : "");
    setError(null);
    setEditingRecurrenceId(props.recurrenceId ?? null);
    setEditingRecurrenceLabel(props.recurrenceRule ?? null);
    // Repeat fields always start fresh for whichever appointment is being
    // opened — not carried over from whatever was left in the form before.
    setRepeatEnabled(false);
    setRepeatFrequency("weekly");
    setRepeatEndMode("noEnd");
    setRepeatCount(4);
    setChangeRepeatSettings(false);
    setFormOpen(true);
  }

  function openEditForm(click: EventClickArg) {
    const props = click.event.extendedProps as { isBlocked?: boolean };
    if (props.isBlocked) {
      openBlockEditFormFromEvent(click.event);
      return;
    }
    openEditFormFromEvent(click.event);
  }

  function resetBlockForm() {
    setEditingBlockId(null);
    setBlockStaffId("");
    setBlockLabel("");
    setBlockStart("");
    setBlockEnd("");
  }

  function closeBlockForm() {
    setBlockFormOpen(false);
    setError(null);
    resetBlockForm();
  }

  function openNewBlockForm(initialStart?: Date, initialStaffId?: string, initialEnd?: Date) {
    resetBlockForm();
    setError(null);
    if (initialStart) {
      const startValue = toLocalInputValue(initialStart);
      setBlockStart(startValue);
      setBlockEnd(
        initialEnd && initialEnd > initialStart
          ? toLocalInputValue(initialEnd)
          : addMinutesToLocalValue(startValue, 30)
      );
    }
    if (initialStaffId) setBlockStaffId(initialStaffId);
    setBlockFormOpen(true);
  }

  // Shared by both ways of opening an existing blocked time: clicking a
  // FullCalendar event (Month/Day views) or an entry in the custom Week grid.
  function openBlockEditFormFromEvent(ev: {
    start: Date | null;
    end: Date | null;
    extendedProps: unknown;
  }) {
    const props = ev.extendedProps as {
      blockedId: string;
      staffId: string | null;
      label?: string | null;
    };
    setEditingBlockId(props.blockedId);
    setBlockStaffId(props.staffId ?? "");
    setBlockLabel(props.label ?? "");
    setBlockStart(ev.start ? toLocalInputValue(ev.start) : "");
    setBlockEnd(ev.end ? toLocalInputValue(ev.end) : "");
    setError(null);
    setBlockFormOpen(true);
  }

  function handleBlockSave(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!blockStart || !blockEnd) {
      setError("Please set a start and end time.");
      return;
    }
    if (new Date(blockEnd) <= new Date(blockStart)) {
      setError("End time must be after the start time.");
      return;
    }

    // A kiosk device has no personal login — a real staff member must
    // confirm this with their own PIN before it's saved.
    if (isKiosk) {
      setPinFor("block_save");
      return;
    }

    performBlockSave();
  }

  async function performBlockSave(confirmedBy?: Staff) {
    setPinFor(null);

    const payload = {
      staff_id: blockStaffId || null,
      start_time: new Date(blockStart).toISOString(),
      end_time: new Date(blockEnd).toISOString(),
      label: blockLabel.trim() || null,
    };

    const { error } = editingBlockId
      ? await supabase.from("blocked_times").update(payload).eq("id", editingBlockId)
      : await supabase.from("blocked_times").insert(payload);

    if (error) {
      setError(error.message);
      return;
    }

    if (confirmedBy) {
      await logKioskAction({
        staffId: confirmedBy.id,
        action: editingBlockId ? "blocked_time_update" : "blocked_time_create",
        recordId: editingBlockId ?? null,
      });
    }

    closeBlockForm();
    loadBlockedTimes();
  }

  function handleBlockDelete() {
    if (!editingBlockId) return;
    if (!confirm("Remove this blocked time?")) return;

    if (isKiosk) {
      setPinFor("block_delete");
      return;
    }

    performBlockDelete();
  }

  async function performBlockDelete(confirmedBy?: Staff) {
    setPinFor(null);
    if (!editingBlockId) return;

    const { error } = await supabase.from("blocked_times").delete().eq("id", editingBlockId);
    if (error) {
      setError(error.message);
      return;
    }

    if (confirmedBy) {
      await logKioskAction({
        staffId: confirmedBy.id,
        action: "blocked_time_delete",
        recordId: editingBlockId,
      });
    }

    closeBlockForm();
    loadBlockedTimes();
  }

  // A single click/tap on an empty calendar slot opens the booking modal at
  // that time. (Used to require a double-click, but that doesn't translate
  // well to touch — a double-tap on mobile often just gets eaten by the
  // browser, e.g. as a zoom gesture — so booking from the calendar grid
  // didn't work on phones/tablets. One click works everywhere.) In the Day
  // view's per-staff columns, a click also carries which resource (staff
  // column) it landed in, so the new booking defaults to that staff member.
  function handleDateClick(clickInfo: DateClickArg) {
    // While "Block time" mode is active, a click/drag on the grid is for
    // drawing a blocked time (see handleBlockTimeSelect) — don't also pop
    // open the new-appointment form for the same interaction.
    if (blockSelectMode) return;
    const resource = (
      clickInfo as unknown as {
        resource?: { id: string; extendedProps?: { offToday?: boolean } };
      }
    ).resource;
    // A greyed-out "(Off today)" column is shown for visibility only — it's
    // not bookable, since the staff member isn't actually working that day.
    if (resource?.extendedProps?.offToday) return;
    const resourceId = resource?.id;
    openNewForm(clickInfo.date, resourceId && resourceId !== "unassigned" ? resourceId : undefined);
  }

  // Day-view-only: fires when the user finishes a click-and-drag on the
  // grid while "Block time" mode is on (see the Block time button and the
  // `selectable`/`select` props on <FullCalendar>). The staff lane that was
  // dragged in becomes the blocked time's staff, and the dragged range
  // becomes its start/end — the only thing left to fill in is the label,
  // so the modal opens with everything else already set and the label
  // field focused.
  function handleBlockTimeSelect(selectInfo: DateSelectArg) {
    setBlockSelectMode(false);
    selectInfo.view.calendar.unselect();

    const resource = (
      selectInfo as unknown as {
        resource?: { id: string; extendedProps?: { offToday?: boolean } };
      }
    ).resource;
    // Same "not bookable" guard as a normal click — don't create a blocked
    // time in a column that isn't actually staffed today.
    if (resource?.extendedProps?.offToday) return;
    const resourceId = resource?.id;

    setFocusLabelOnOpen(true);
    openNewBlockForm(
      selectInfo.start,
      resourceId && resourceId !== "unassigned" ? resourceId : undefined,
      selectInfo.end
    );
  }

  // No "already added" guard — the same service can be booked more than
  // once on one appointment (e.g. two coats of something, or two people's
  // worth of the same add-on), so clicking a service that's already in the
  // list just adds another instance of it rather than being blocked.
  function handleAddService(id: string) {
    if (!id) return;
    const next = [...serviceIds, id];
    setServiceIds(next);
    setServiceKeys((keys) => [...keys, crypto.randomUUID()]);
    setServiceSearch("");
    recomputeEnd(next, start);
  }

  function handleRemoveService(index: number) {
    const next = serviceIds.filter((_, i) => i !== index);
    setServiceIds(next);
    setServiceKeys((keys) => keys.filter((_, i) => i !== index));
    recomputeEnd(next, start);
  }

  // Free drag-to-reorder of this booking's own services — order is specific
  // to this appointment and not tied to category or the Services page order.
  // Takes ServiceSlot[] (one entry per booked instance, each with its own
  // unique slotId — see selectedServiceSlots below) rather than Service[],
  // since the same service can appear more than once; serviceId is what
  // actually gets saved.
  function handleServicesReorder(newOrder: ServiceSlot[]) {
    setServiceIds(newOrder.map((s) => s.serviceId));
    setServiceKeys(newOrder.map((s) => s.id));
  }

  function handleStartChange(newStart: string) {
    setStart(newStart);
    recomputeEnd(serviceIds, newStart);
  }

  // Returns a confirmation message if the chosen staff member isn't
  // scheduled to work at this time (per their shift for that date,
  // overrides included) — null if there's nothing to warn about (no staff
  // picked, or the time is within their hours).
  function workingHoursWarning(): string | null {
    if (!staffId || !start || !end) return null;
    const member = staff.find((s) => s.id === staffId);
    if (!member) return null;

    const apptDate = new Date(start);
    const shift = getEffectiveShift(member, apptDate, weeklyShifts, overrides);
    const dayLabel = apptDate.toLocaleDateString("en-GB", {
      weekday: "long",
      day: "numeric",
      month: "long",
    });

    if (!shift.working) {
      return `${member.full_name} isn't scheduled to work on ${dayLabel}. Book this appointment anyway?`;
    }

    const timeOfDay = (value: string) => value.slice(11, 16); // "YYYY-MM-DDTHH:MM" -> "HH:MM"
    const apptStart = timeOfDay(start);
    const apptEnd = timeOfDay(end);
    const shiftStart = shift.start.slice(0, 5);
    const shiftEnd = shift.end.slice(0, 5);

    if (apptStart < shiftStart || apptEnd > shiftEnd) {
      return `This is outside ${member.full_name}'s working hours on ${dayLabel} (${formatTimeLabel(
        shift.start
      )}–${formatTimeLabel(shift.end)}). Book this appointment anyway?`;
    }

    return null;
  }

  // Warns before booking any lash/brow tint, lift or extension service for
  // a customer with no patch test on record, or one that's gone stale —
  // doesn't block the save, just makes sure it's a deliberate choice.
  function patchTestWarning(): string | null {
    const needsPatchTest = selectedServiceSlots.some((s) => s.category === PATCH_TEST_CATEGORY);
    if (!needsPatchTest) return null;

    const name = selectedCustomerName || "This customer";
    if (!selectedCustomerPatchTestAt) {
      return `${name} has no patch test on record for lash/brow tint, lift or extensions. Book anyway?`;
    }

    const tested = new Date(`${selectedCustomerPatchTestAt}T00:00:00`);
    const monthsSince = (Date.now() - tested.getTime()) / (1000 * 60 * 60 * 24 * 30.44);
    if (monthsSince > PATCH_TEST_VALIDITY_MONTHS) {
      const label = tested.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
      return `${name}'s last patch test was on ${label}, more than ${PATCH_TEST_VALIDITY_MONTHS} months ago. Book anyway?`;
    }

    return null;
  }

  // Checks a freshly booked set of repeat occurrences against this staff
  // member's other existing bookings (whatever's currently loaded in
  // `events` — every non-cancelled appointment, no matter how far out) and
  // returns every overlap found, across the whole series, not just the
  // first occurrence. Purely informational — the booking has already been
  // saved by the time this runs.
  function findRepeatClashes(
    occurrences: { start: string; end: string }[],
    targetStaffId: string
  ): RepeatClash[] {
    const clashes: RepeatClash[] = [];
    for (const occ of occurrences) {
      const occStart = new Date(occ.start).getTime();
      const occEnd = new Date(occ.end).getTime();
      for (const ev of events) {
        const props = ev.extendedProps as
          | { staffId?: string | null; status?: string; customerName?: string }
          | undefined;
        if (props?.staffId !== targetStaffId || props?.status !== "booked") continue;
        const evStart = new Date(ev.start as string).getTime();
        const evEnd = new Date(ev.end as string).getTime();
        if (evStart < occEnd && evEnd > occStart) {
          clashes.push({
            occurrenceStart: occ.start,
            occurrenceEnd: occ.end,
            withCustomerName: props.customerName || "another customer",
            withStart: ev.start as string,
            withEnd: ev.end as string,
          });
        }
      }
    }
    return clashes;
  }

  // A non-blocking heads-up (not a confirm — nothing to decide here) shown
  // while the form is open if the selected customer's birthday falls
  // within a few days of this appointment's date either way.
  function birthdayNote(): string | null {
    if (!selectedCustomerBirthday || !start) return null;
    const diff = daysToNearestAnnualDate(selectedCustomerBirthday, new Date(start));
    if (diff < -BIRTHDAY_NOTE_WINDOW_DAYS || diff > BIRTHDAY_NOTE_WINDOW_DAYS) return null;

    const label = new Date(`${selectedCustomerBirthday}T00:00:00`).toLocaleDateString("en-GB", {
      day: "numeric",
      month: "long",
    });
    const name = selectedCustomerName || "This customer";
    if (diff === 0) return `\u{1F382} It's ${name}'s birthday today!`;
    if (diff > 0) return `\u{1F382} ${name}'s birthday (${label}) is in ${diff} day${diff === 1 ? "" : "s"}.`;
    const since = -diff;
    return `\u{1F382} ${name}'s birthday (${label}) was ${since} day${since === 1 ? "" : "s"} ago.`;
  }

  function handleSave(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!start || !end) {
      setError("Start and end time are required.");
      return;
    }

    const warning = workingHoursWarning();
    if (warning && !confirm(warning)) {
      return;
    }

    const patchWarning = patchTestWarning();
    if (patchWarning && !confirm(patchWarning)) {
      return;
    }

    // The repeat pattern itself was changed (frequency/end/count) for an
    // appointment that's already part of a series — there's no "just this
    // one" option here (a frequency only makes sense going forward), so
    // skip the usual one/following picker and confirm this one directly.
    if (editingId && editingRecurrenceId && changeRepeatSettings) {
      if (
        !confirm(
          "This replaces every later appointment in the series (from this one onward) with a fresh set on the new schedule below. Anything already passed is left untouched. Continue?"
        )
      ) {
        return;
      }
      proceedWithRepeatChange();
      return;
    }

    // Editing an occurrence that's part of a repeating series — ask
    // whether this new time/staff/services should apply to just this
    // occurrence or to it and every later one in the series too.
    if (editingId && editingRecurrenceId) {
      setEditScopeOpen(true);
      return;
    }

    proceedWithSave("one");
  }

  function chooseEditScope(scope: RecurrenceScope) {
    setEditScopeOpen(false);
    const confirmText =
      scope === "following"
        ? "Apply these changes to this appointment and every later appointment in the series? Each one keeps its own date — only the time of day, staff and services update. Appointments that have already passed are left alone."
        : "Save changes to just this appointment? The rest of the series will be left alone.";
    if (!confirm(confirmText)) return;
    proceedWithSave(scope);
  }

  function proceedWithSave(scope: RecurrenceScope) {
    setPendingEditScope(scope);
    // A kiosk device has no personal login — a real staff member must
    // confirm this save with their own PIN before it happens.
    if (isKiosk) {
      setPinFor("save");
      return;
    }

    performSave(scope);
  }

  function proceedWithRepeatChange() {
    // A kiosk device has no personal login — a real staff member must
    // confirm this save with their own PIN before it happens.
    if (isKiosk) {
      setPinFor("save_repeat_change");
      return;
    }

    performRepeatSettingsChange();
  }

  // Changing the repeat frequency/end/count of an appointment that's
  // already part of a series: update this occurrence itself (time, staff,
  // services — same as a normal single-occurrence save), then replace every
  // later occurrence in the series with a fresh set generated from the new
  // schedule, starting right after this one. Anything already in the past
  // is left untouched, same as "this and every later appointment" elsewhere.
  async function performRepeatSettingsChange(confirmedBy?: Staff) {
    setPinFor(null);
    if (!editingId || !editingRecurrenceId || !editingOriginalStart || !start || !end) return;

    const newStart = new Date(start);
    const newEnd = new Date(end);
    const durationMs = newEnd.getTime() - newStart.getTime();

    const { error: updateError } = await supabase
      .from("appointments")
      .update({
        staff_id: staffId || null,
        customer_id: customerId || null,
        start_time: newStart.toISOString(),
        end_time: newEnd.toISOString(),
      })
      .eq("id", editingId);
    if (updateError) {
      setError(updateError.message);
      return;
    }

    const { error: delSvcError } = await supabase
      .from("appointment_services")
      .delete()
      .eq("appointment_id", editingId);
    if (delSvcError) {
      setError(delSvcError.message);
      return;
    }
    if (serviceIds.length > 0) {
      const { error: linkError } = await supabase.from("appointment_services").insert(
        serviceIds.map((service_id, position) => ({
          appointment_id: editingId,
          service_id,
          position,
        }))
      );
      if (linkError) {
        setError(linkError.message);
        return;
      }
    }

    // Drop every occurrence after this one in the series — they're about to
    // be replaced on the new schedule. appointment_services rows for them
    // cascade-delete automatically.
    const { data: laterRows, error: laterError } = await supabase
      .from("appointments")
      .select("id")
      .eq("recurrence_id", editingRecurrenceId)
      .gt("start_time", editingOriginalStart);
    if (laterError) {
      setError(laterError.message);
      return;
    }
    const laterIds = (laterRows ?? []).map((r) => r.id as string);
    if (laterIds.length > 0) {
      const { error: delApptError } = await supabase.from("appointments").delete().in("id", laterIds);
      if (delApptError) {
        setError(delApptError.message);
        return;
      }
    }

    const occurrenceCount =
      repeatEndMode === "noEnd"
        ? NO_END_OCCURRENCE_COUNT[repeatFrequency]
        : Math.max(2, Math.min(MAX_OCCURRENCES, Math.round(repeatCount)));
    const recurrenceRule =
      repeatEndMode === "noEnd"
        ? `${repeatLabel(repeatFrequency)}, no end date`
        : repeatLabel(repeatFrequency);

    const { error: ruleError } = await supabase
      .from("appointments")
      .update({ recurrence_rule: recurrenceRule })
      .eq("id", editingId);
    if (ruleError) {
      setError(ruleError.message);
      return;
    }

    // First entry of computeRepeatStarts is this occurrence itself — only
    // the ones after it are new rows to insert.
    const laterStarts = computeRepeatStarts(newStart, repeatFrequency, occurrenceCount).slice(1);
    if (laterStarts.length > 0) {
      const newRows = laterStarts.map((occStart) => {
        const occEnd = new Date(occStart.getTime() + durationMs);
        return {
          id: crypto.randomUUID(),
          staff_id: staffId || null,
          customer_id: customerId || null,
          start_time: occStart.toISOString(),
          end_time: occEnd.toISOString(),
          recurrence_id: editingRecurrenceId,
          recurrence_rule: recurrenceRule,
        };
      });
      const { error: insertError } = await supabase.from("appointments").insert(newRows);
      if (insertError) {
        setError(insertError.message);
        return;
      }
      if (serviceIds.length > 0) {
        const serviceLinkRows = newRows.flatMap((row) =>
          serviceIds.map((service_id, position) => ({
            appointment_id: row.id,
            service_id,
            position,
          }))
        );
        const { error: linkError } = await supabase.from("appointment_services").insert(serviceLinkRows);
        if (linkError) {
          setError(linkError.message);
          return;
        }
      }
    }

    if (confirmedBy) {
      await logKioskAction({
        staffId: confirmedBy.id,
        action: "appointment_update_repeat_settings",
        recordId: editingId,
      });
    }

    closeForm();
    loadAppointments();
  }

  async function performSave(scope: RecurrenceScope, confirmedBy?: Staff) {
    setPinFor(null);

    // Editing an existing appointment.
    if (editingId) {
      const newStart = new Date(start);
      const newEnd = new Date(end);
      const durationMs = newEnd.getTime() - newStart.getTime();

      // Only a genuine change to the START time counts as a reschedule —
      // the end time alone moving (e.g. because a longer/shorter service
      // was swapped in) doesn't get a "rescheduled by" stamp or the "moved"
      // email further down, since the customer's appointment is still at
      // the same time as far as they're concerned. Swapping staff doesn't
      // count either.
      const timeChanged = newStart.toISOString() !== editingOriginalStart;
      // Whether the set of booked services changed (ignoring reordering) —
      // used so the "what's changed" email can call this out, and so it's
      // sent even when only the services changed and the time didn't.
      const servicesChanged =
        JSON.stringify([...serviceIds].sort()) !==
        JSON.stringify([...editingOriginalServiceIds].sort());
      const actor = confirmedBy ?? loggedInStaff;
      const rescheduleStampFields = timeChanged
        ? { rescheduled_by: actor?.id ?? null, rescheduled_at: new Date().toISOString() }
        : {};

      // Which rows this save touches: just this one, or this one plus
      // every later occurrence in the same series (never anything that's
      // already in the past).
      let targetIds = [editingId];
      if (scope === "following" && editingRecurrenceId && editingOriginalStart) {
        const { data: laterRows, error: laterError } = await supabase
          .from("appointments")
          .select("id")
          .eq("recurrence_id", editingRecurrenceId)
          .gte("start_time", editingOriginalStart);
        if (laterError) {
          setError(laterError.message);
          return;
        }
        const ids = (laterRows ?? []).map((r) => r.id as string);
        targetIds = ids.includes(editingId) ? ids : [...ids, editingId];
      }

      if (targetIds.length > 1) {
        // Staff and customer are the same for every targeted row. Start/end
        // can't be bulk-set the same way though — each later occurrence
        // keeps its own date, only taking on the newly-edited time-of-day
        // and duration — so those are fetched and updated row by row.
        const { error: bulkError } = await supabase
          .from("appointments")
          .update({ staff_id: staffId || null, customer_id: customerId || null })
          .in("id", targetIds);
        if (bulkError) {
          setError(bulkError.message);
          return;
        }

        const { data: rowsToReschedule, error: rowsError } = await supabase
          .from("appointments")
          .select("id, start_time")
          .in("id", targetIds);
        if (rowsError) {
          setError(rowsError.message);
          return;
        }
        const rescheduleResults = await Promise.all(
          (rowsToReschedule ?? []).map((row) => {
            const occDate = new Date(row.start_time as string);
            const occStart = new Date(occDate);
            occStart.setHours(
              newStart.getHours(),
              newStart.getMinutes(),
              newStart.getSeconds(),
              newStart.getMilliseconds()
            );
            const occEnd = new Date(occStart.getTime() + durationMs);
            return supabase
              .from("appointments")
              .update({
                start_time: occStart.toISOString(),
                end_time: occEnd.toISOString(),
                ...rescheduleStampFields,
              })
              .eq("id", row.id);
          })
        );
        const rescheduleError = rescheduleResults.find((r) => r.error)?.error;
        if (rescheduleError) {
          setError(rescheduleError.message);
          return;
        }
      } else {
        const payload = {
          staff_id: staffId || null,
          customer_id: customerId || null,
          start_time: newStart.toISOString(),
          end_time: newEnd.toISOString(),
          ...rescheduleStampFields,
        };
        const { error } = await supabase.from("appointments").update(payload).eq("id", editingId);
        if (error) {
          setError(error.message);
          return;
        }
      }

      // Replace the existing service links (for every targeted row) with
      // the current list + order.
      const { error: delError } = await supabase
        .from("appointment_services")
        .delete()
        .in("appointment_id", targetIds);
      if (delError) {
        setError(delError.message);
        return;
      }
      if (serviceIds.length > 0) {
        const { error: linkError } = await supabase.from("appointment_services").insert(
          targetIds.flatMap((appointment_id) =>
            serviceIds.map((service_id, position) => ({
              appointment_id,
              service_id,
              position,
            }))
          )
        );
        if (linkError) {
          setError(linkError.message);
          return;
        }
      }

      // This was a plain, non-repeating appointment and "Repeat this
      // appointment" was turned on while editing it — turn it into the
      // first occurrence of a brand new series: stamp a fresh recurrence_id
      // onto the row just saved above, then insert the rest of the series
      // starting from its (possibly just-changed) time.
      if (!editingRecurrenceId && repeatEnabled && targetIds.length === 1) {
        const occurrenceCount =
          repeatEndMode === "noEnd"
            ? NO_END_OCCURRENCE_COUNT[repeatFrequency]
            : Math.max(2, Math.min(MAX_OCCURRENCES, Math.round(repeatCount)));
        const recurrenceId = crypto.randomUUID();
        const recurrenceRule =
          repeatEndMode === "noEnd"
            ? `${repeatLabel(repeatFrequency)}, no end date`
            : repeatLabel(repeatFrequency);

        const { error: stampError } = await supabase
          .from("appointments")
          .update({ recurrence_id: recurrenceId, recurrence_rule: recurrenceRule })
          .eq("id", editingId);
        if (stampError) {
          setError(stampError.message);
          return;
        }

        // First entry of computeRepeatStarts is this occurrence itself —
        // only the ones after it are new rows to insert.
        const laterStarts = computeRepeatStarts(newStart, repeatFrequency, occurrenceCount).slice(1);
        if (laterStarts.length > 0) {
          const newRows = laterStarts.map((occStart) => {
            const occEnd = new Date(occStart.getTime() + durationMs);
            return {
              id: crypto.randomUUID(),
              staff_id: staffId || null,
              customer_id: customerId || null,
              start_time: occStart.toISOString(),
              end_time: occEnd.toISOString(),
              recurrence_id: recurrenceId,
              recurrence_rule: recurrenceRule,
            };
          });
          const { error: insertError } = await supabase.from("appointments").insert(newRows);
          if (insertError) {
            setError(insertError.message);
            return;
          }
          if (serviceIds.length > 0) {
            const serviceLinkRows = newRows.flatMap((row) =>
              serviceIds.map((service_id, position) => ({
                appointment_id: row.id,
                service_id,
                position,
              }))
            );
            const { error: linkError } = await supabase
              .from("appointment_services")
              .insert(serviceLinkRows);
            if (linkError) {
              setError(linkError.message);
              return;
            }
          }
        }
      }

      if (confirmedBy) {
        await logKioskAction({
          staffId: confirmedBy.id,
          action:
            !editingRecurrenceId && repeatEnabled
              ? "appointment_update_start_repeat"
              : targetIds.length > 1
              ? "appointment_update_following"
              : "appointment_update",
          recordId: editingId,
        });
      }

      // Only offer to email about this edit when the start time or the
      // booked services actually changed — not for every tweak (e.g.
      // reassigning staff doesn't need an email).
      if (
        (timeChanged || servicesChanged) &&
        selectedCustomerEmail &&
        !selectedCustomerOptOut &&
        emailSettings.send_moved
      ) {
        const recurrenceNote =
          targetIds.length > 1 && timeChanged
            ? "This new time also applies to every later appointment in the series — each keeps its own date."
            : null;
        const promptLabel = timeChanged
          ? "this time change"
          : "these changes to the booked services";
        if (confirm(`Email ${selectedCustomerName || "the customer"} about ${promptLabel}?`)) {
          sendAppointmentEmail({
            kind: "moved",
            to: selectedCustomerEmail,
            customerName: selectedCustomerName || "there",
            staffName: staff.find((s) => s.id === staffId)?.full_name ?? null,
            serviceNames: selectedServiceSlots.map((s) => s.name),
            startTime: newStart.toISOString(),
            endTime: newEnd.toISOString(),
            previousStartTime: timeChanged ? editingOriginalStart : undefined,
            previousServiceNames: servicesChanged
              ? editingOriginalServiceIds.map(
                  (id) => services.find((s) => s.id === id)?.name ?? "Unknown service"
                )
              : undefined,
            recurrenceNote,
          });
        }
      }

      closeForm();
      loadAppointments();
      return;
    }

    // Creating a new appointment — one row, or (if "Repeat" is on) several
    // rows sharing a generated recurrence_id, one per occurrence. Each
    // occurrence's id is generated client-side so appointment_services can
    // be linked up without depending on the order rows come back in.
    const occurrenceCount = !repeatEnabled
      ? 1
      : repeatEndMode === "noEnd"
      ? NO_END_OCCURRENCE_COUNT[repeatFrequency]
      : Math.max(2, Math.min(MAX_OCCURRENCES, Math.round(repeatCount)));
    const recurrenceId = repeatEnabled ? crypto.randomUUID() : null;
    const recurrenceRule = recurrenceId
      ? repeatEndMode === "noEnd"
        ? `${repeatLabel(repeatFrequency)}, no end date`
        : repeatLabel(repeatFrequency)
      : null;
    const firstStart = new Date(start);
    const durationMs = new Date(end).getTime() - firstStart.getTime();
    const occurrenceStarts = repeatEnabled
      ? computeRepeatStarts(firstStart, repeatFrequency, occurrenceCount)
      : [firstStart];

    const appointmentRows = occurrenceStarts.map((occStart) => {
      const occEnd = new Date(occStart.getTime() + durationMs);
      return {
        id: crypto.randomUUID(),
        staff_id: staffId || null,
        customer_id: customerId || null,
        start_time: occStart.toISOString(),
        end_time: occEnd.toISOString(),
        recurrence_id: recurrenceId,
        recurrence_rule: recurrenceRule,
      };
    });

    // Checked against `events` (everything currently loaded) before these
    // new rows are inserted, so this never matches the booking against
    // itself.
    const newClashes =
      repeatEnabled && staffId
        ? findRepeatClashes(
            appointmentRows.map((row) => ({ start: row.start_time, end: row.end_time })),
            staffId
          )
        : [];

    const { error: insertError } = await supabase.from("appointments").insert(appointmentRows);
    if (insertError) {
      setError(insertError.message);
      return;
    }

    if (serviceIds.length > 0) {
      const serviceLinkRows = appointmentRows.flatMap((row) =>
        serviceIds.map((service_id, position) => ({
          appointment_id: row.id,
          service_id,
          position,
        }))
      );
      const { error: linkError } = await supabase
        .from("appointment_services")
        .insert(serviceLinkRows);
      if (linkError) {
        setError(linkError.message);
        return;
      }
    }

    if (confirmedBy) {
      await logKioskAction({
        staffId: confirmedBy.id,
        action: "appointment_create",
        recordId: appointmentRows[0]?.id ?? null,
      });
    }

    // Booking confirmations go out automatically (no need to ask, unlike
    // cancelling/rescheduling) — just one email even for a repeating
    // series, covering the first occurrence and noting that it repeats.
    if (selectedCustomerEmail && !selectedCustomerOptOut && emailSettings.send_confirmation) {
      const firstRow = appointmentRows[0];
      sendAppointmentEmail({
        kind: "confirmation",
        to: selectedCustomerEmail,
        customerName: selectedCustomerName || "there",
        staffName: staff.find((s) => s.id === staffId)?.full_name ?? null,
        serviceNames: selectedServiceSlots.map((s) => s.name),
        startTime: firstRow.start_time,
        endTime: firstRow.end_time,
        recurrenceNote: recurrenceRule,
      });
    }

    closeForm();
    loadAppointments();
    if (newClashes.length > 0) setRepeatClashes(newClashes);
  }

  // If this appointment is part of a repeating series, ask which to delete
  // instead of a plain yes/no confirm.
  function handleDelete() {
    if (!editingId) return;
    if (editingRecurrenceId) {
      setDeleteChoiceOpen(true);
      return;
    }
    if (!confirm("Delete this appointment?")) return;
    proceedWithDelete("one");
  }

  function chooseDeleteScope(scope: "one" | "following" | "series") {
    setDeleteChoiceOpen(false);
    const confirmText =
      scope === "series"
        ? "Delete this appointment and every other occurrence in this repeating series? This can't be undone."
        : scope === "following"
        ? "Delete this appointment and every later appointment in the series? This can't be undone. Appointments that have already passed are left alone."
        : "Delete this appointment? The rest of the series will be left alone.";
    if (!confirm(confirmText)) return;
    proceedWithDelete(scope);
  }

  function proceedWithDelete(scope: "one" | "following" | "series") {
    setPendingDeleteScope(scope);
    if (isKiosk) {
      setPinFor("delete");
      return;
    }
    performDelete(scope);
  }

  async function performDelete(scope: "one" | "following" | "series", confirmedBy?: Staff) {
    setPinFor(null);
    if (!editingId) return;

    // Captured before the delete happens — once the row's gone there's
    // nothing left to look this up from.
    const cancelledDetails = {
      customerEmail: selectedCustomerEmail,
      customerName: selectedCustomerName || "there",
      staffName: staff.find((s) => s.id === staffId)?.full_name ?? null,
      serviceNames: selectedServiceSlots.map((s) => s.name),
      startTime: start ? new Date(start).toISOString() : "",
      endTime: end ? new Date(end).toISOString() : "",
    };

    const { error } =
      scope === "series" && editingRecurrenceId
        ? await supabase.from("appointments").delete().eq("recurrence_id", editingRecurrenceId)
        : scope === "following" && editingRecurrenceId && editingOriginalStart
        ? await supabase
            .from("appointments")
            .delete()
            .eq("recurrence_id", editingRecurrenceId)
            .gte("start_time", editingOriginalStart)
        : await supabase.from("appointments").delete().eq("id", editingId);

    if (error) {
      setError(error.message);
      return;
    }

    if (confirmedBy) {
      await logKioskAction({
        staffId: confirmedBy.id,
        action:
          scope === "series"
            ? "appointment_delete_series"
            : scope === "following"
            ? "appointment_delete_following"
            : "appointment_delete",
        recordId: editingId,
      });
    }

    if (
      cancelledDetails.customerEmail &&
      cancelledDetails.startTime &&
      !selectedCustomerOptOut &&
      emailSettings.send_cancelled
    ) {
      const prompt =
        scope === "following"
          ? `Email ${cancelledDetails.customerName} that this and their later appointments were cancelled?`
          : `Email ${cancelledDetails.customerName} that this appointment was cancelled?`;
      if (confirm(prompt)) {
        sendAppointmentEmail({
          kind: "cancelled",
          to: cancelledDetails.customerEmail,
          customerName: cancelledDetails.customerName,
          staffName: cancelledDetails.staffName,
          serviceNames: cancelledDetails.serviceNames,
          startTime: cancelledDetails.startTime,
          endTime: cancelledDetails.endTime,
          recurrenceNote:
            scope === "series"
              ? "This cancels every occurrence in the repeating series."
              : scope === "following"
              ? "This cancels this appointment and every later appointment in the repeating series."
              : null,
        });
      }
    }

    closeForm();
    loadAppointments();
  }

  // "No show" is only offered once the appointment's start time has passed —
  // mirrors the same past/future test used elsewhere (isPastEvent), just
  // against the form's own `start` field rather than a calendar event.
  function isEditingStartInPast(): boolean {
    if (!start) return false;
    return new Date(start).getTime() < nowMs;
  }

  function handleCancelAppointment() {
    if (!editingId) return;
    if (editingRecurrenceId) {
      setCancelScopeOpen(true);
      return;
    }
    if (!confirm("Cancel this appointment? It'll stay on record as cancelled.")) return;
    proceedWithCancel("one");
  }

  function chooseCancelScope(scope: RecurrenceScope) {
    setCancelScopeOpen(false);
    const confirmText =
      scope === "following"
        ? "Cancel this appointment and every later appointment in the series? They'll stay on record as cancelled. Appointments that have already passed are left alone."
        : "Cancel this appointment? It'll stay on record as cancelled. The rest of the series will be left alone.";
    if (!confirm(confirmText)) return;
    proceedWithCancel(scope);
  }

  function proceedWithCancel(scope: RecurrenceScope) {
    setPendingCancelScope(scope);
    if (isKiosk) {
      setPinFor("cancel");
      return;
    }
    performCancel(scope);
  }

  async function performCancel(scope: RecurrenceScope, confirmedBy?: Staff) {
    setPinFor(null);
    if (!editingId) return;

    const details = {
      customerEmail: selectedCustomerEmail,
      customerName: selectedCustomerName || "there",
      staffName: staff.find((s) => s.id === staffId)?.full_name ?? null,
      serviceNames: selectedServiceSlots.map((s) => s.name),
      startTime: start ? new Date(start).toISOString() : "",
      endTime: end ? new Date(end).toISOString() : "",
    };

    // Whoever is actually confirming this — the kiosk PIN holder if it came
    // through that flow, otherwise whichever staff member is logged in.
    const actor = confirmedBy ?? loggedInStaff;
    const statusChangePayload = {
      status: "cancelled" as const,
      status_changed_by: actor?.id ?? null,
      status_changed_at: new Date().toISOString(),
    };

    const bulk = scope === "following" && editingRecurrenceId && editingOriginalStart;
    const { error } = bulk
      ? await supabase
          .from("appointments")
          .update(statusChangePayload)
          .eq("recurrence_id", editingRecurrenceId)
          .gte("start_time", editingOriginalStart)
      : await supabase.from("appointments").update(statusChangePayload).eq("id", editingId);

    if (error) {
      setError(error.message);
      return;
    }

    if (confirmedBy) {
      await logKioskAction({
        staffId: confirmedBy.id,
        action: bulk ? "appointment_cancel_following" : "appointment_cancel",
        recordId: editingId,
      });
    }

    if (details.customerEmail && details.startTime && !selectedCustomerOptOut && emailSettings.send_cancelled) {
      const prompt = bulk
        ? `Email ${details.customerName} that this and their later appointments were cancelled?`
        : `Email ${details.customerName} that this appointment was cancelled?`;
      if (confirm(prompt)) {
        sendAppointmentEmail({
          kind: "cancelled",
          to: details.customerEmail,
          customerName: details.customerName,
          staffName: details.staffName,
          serviceNames: details.serviceNames,
          startTime: details.startTime,
          endTime: details.endTime,
          recurrenceNote: bulk
            ? "This cancels this appointment and every later appointment in the repeating series."
            : null,
        });
      }
    }

    closeForm();
    loadAppointments();
  }

  function handleNoShow() {
    if (!editingId) return;
    if (!confirm("Mark this appointment as a no-show? It'll stay on record.")) return;
    if (isKiosk) {
      setPinFor("no_show");
      return;
    }
    performNoShow();
  }

  async function performNoShow(confirmedBy?: Staff) {
    setPinFor(null);
    if (!editingId) return;

    const details = {
      customerEmail: selectedCustomerEmail,
      customerName: selectedCustomerName || "there",
      staffName: staff.find((s) => s.id === staffId)?.full_name ?? null,
      serviceNames: selectedServiceSlots.map((s) => s.name),
      startTime: start ? new Date(start).toISOString() : "",
      endTime: end ? new Date(end).toISOString() : "",
    };

    const actor = confirmedBy ?? loggedInStaff;
    const { error } = await supabase
      .from("appointments")
      .update({
        status: "no_show",
        status_changed_by: actor?.id ?? null,
        status_changed_at: new Date().toISOString(),
      })
      .eq("id", editingId);

    if (error) {
      setError(error.message);
      return;
    }

    if (confirmedBy) {
      await logKioskAction({ staffId: confirmedBy.id, action: "appointment_no_show", recordId: editingId });
    }

    if (details.customerEmail && details.startTime && !selectedCustomerOptOut && emailSettings.send_no_show) {
      if (confirm(`Email ${details.customerName} that they were marked as a no-show?`)) {
        sendAppointmentEmail({
          kind: "no_show",
          to: details.customerEmail,
          customerName: details.customerName,
          staffName: details.staffName,
          serviceNames: details.serviceNames,
          startTime: details.startTime,
          endTime: details.endTime,
          recurrenceNote: null,
        });
      }
    }

    closeForm();
    loadAppointments();
  }

  function handleMarkBooked() {
    if (!editingId) return;
    if (!confirm("Mark this appointment as booked again?")) return;
    if (isKiosk) {
      setPinFor("mark_booked");
      return;
    }
    performMarkBooked();
  }

  async function performMarkBooked(confirmedBy?: Staff) {
    setPinFor(null);
    if (!editingId) return;

    const actor = confirmedBy ?? loggedInStaff;
    const { error } = await supabase
      .from("appointments")
      .update({
        status: "booked",
        status_changed_by: actor?.id ?? null,
        status_changed_at: new Date().toISOString(),
      })
      .eq("id", editingId);

    if (error) {
      setError(error.message);
      return;
    }

    if (confirmedBy) {
      await logKioskAction({
        staffId: confirmedBy.id,
        action: "appointment_restore_booked",
        recordId: editingId,
      });
    }

    closeForm();
    loadAppointments();
  }

  // Opens the Cash/Bank Transfer choice — the actual write happens in
  // performCheckout once one is picked (and, on a kiosk, a PIN confirms it).
  function handleCheckout() {
    if (!editingId) return;
    setCheckoutChoiceOpen(true);
  }

  function chooseCheckoutMethod(method: PaymentMethod) {
    setCheckoutChoiceOpen(false);
    setPendingCheckoutMethod(method);
    if (isKiosk) {
      setPinFor("checkout");
      return;
    }
    performCheckout(method);
  }

  async function performCheckout(method: PaymentMethod, confirmedBy?: Staff) {
    setPinFor(null);
    if (!editingId) return;

    const actor = confirmedBy ?? loggedInStaff;
    const { error } = await supabase
      .from("appointments")
      .update({
        checked_out_at: new Date().toISOString(),
        payment_method: method,
        checked_out_by_staff_id: actor?.id ?? null,
      })
      .eq("id", editingId);

    if (error) {
      setError(error.message);
      return;
    }

    if (confirmedBy) {
      await logKioskAction({ staffId: confirmedBy.id, action: "appointment_checkout", recordId: editingId });
    }

    setPendingCheckoutMethod(null);
    closeForm();
    loadAppointments();
  }

  function handleUndoCheckout() {
    if (!editingId) return;
    if (!confirm("Undo this checkout? It'll go back to not paid.")) return;
    if (isKiosk) {
      setPinFor("undo_checkout");
      return;
    }
    performUndoCheckout();
  }

  async function performUndoCheckout(confirmedBy?: Staff) {
    setPinFor(null);
    if (!editingId) return;

    const { error } = await supabase
      .from("appointments")
      .update({
        checked_out_at: null,
        payment_method: null,
        checked_out_by_staff_id: null,
        // A bank transfer that's already been acknowledged in the Admin >
        // Bank Transfers panel is no longer a valid record once the
        // checkout itself is undone.
        bank_transfer_acknowledged_at: null,
        bank_transfer_acknowledged_by_staff_id: null,
      })
      .eq("id", editingId);

    if (error) {
      setError(error.message);
      return;
    }

    if (confirmedBy) {
      await logKioskAction({ staffId: confirmedBy.id, action: "appointment_undo_checkout", recordId: editingId });
    }

    closeForm();
    loadAppointments();
  }

  // Shared by drag (handleEventDrop) and resize (handleEventResize) below —
  // both change an appointment's start/end the same "moved" way, just via
  // a different FullCalendar gesture.
  function maybeEmailAboutMove(event: {
    start: Date | null;
    end: Date | null;
    extendedProps: unknown;
  }, oldEvent: { start: Date | null; end: Date | null }) {
    const props = event.extendedProps as {
      isBlocked?: boolean;
      customerName?: string;
      customerEmail?: string | null;
      contactOptOut?: boolean;
      staffName?: string;
      services?: { name: string }[];
    };
    // A pure resize (dragging the end handle) changes only the duration,
    // not when the appointment starts — that's not a "time change" from
    // the customer's point of view, so don't offer a "moved" email for it
    // (it would otherwise show the same start time as both "was" and "now").
    const startChanged = !oldEvent.start || !event.start || oldEvent.start.getTime() !== event.start.getTime();
    if (
      props.isBlocked ||
      !props.customerEmail ||
      props.contactOptOut ||
      !event.start ||
      !event.end ||
      !emailSettings.send_moved ||
      !startChanged
    )
      return;

    if (confirm(`Email ${props.customerName || "the customer"} about this time change?`)) {
      sendAppointmentEmail({
        kind: "moved",
        to: props.customerEmail,
        customerName: props.customerName || "there",
        staffName: props.staffName ?? null,
        serviceNames: (props.services ?? []).map((s) => s.name),
        startTime: event.start.toISOString(),
        endTime: event.end.toISOString(),
        previousStartTime: oldEvent.start ? oldEvent.start.toISOString() : undefined,
      });
    }
  }

  // A blocked time's FullCalendar event id is "blocked-<uuid>" (not the
  // blocked_times row's own id — see blockedTimeEvents), so dragging/resizing
  // one needs to target the right table and the right id.
  // In Day view, each column is a staff member's resource, so this reads the
  // staff member (if any) an event currently sits under — null for the
  // "unassigned" column or for a view with no resource columns at all
  // (Month view). Shared by the drag confirm message and the actual save.
  function resourceStaffId(ev: { getResources: () => { id: string }[] }): string | null {
    const id = ev.getResources()[0]?.id;
    return id && id !== "unassigned" ? id : null;
  }

  function handleEventDrop(dropInfo: EventDropArg) {
    const { event } = dropInfo;
    const props = event.extendedProps as { isBlocked?: boolean; blockedId?: string };

    // Dragging is easy to do by accident (or to misjudge by a few minutes),
    // and it writes straight to the database with no further "Save" step —
    // so confirm the new slot before committing it, and put the event back
    // where it was if the move isn't wanted after all. A drag across staff
    // columns (in Day view) is a reassignment, which can happen with or
    // without the time also changing — say so either way.
    const oldStaffId = resourceStaffId(dropInfo.oldEvent);
    const newStaffId = resourceStaffId(event);
    const newStaffName = newStaffId ? staff.find((s) => s.id === newStaffId)?.full_name ?? "this staff member" : "unassigned";
    const timeText = event.start ? formatAuditDateTime(event.start.toISOString()) : "this new time";
    const confirmMessage = props.isBlocked
      ? oldStaffId !== newStaffId
        ? `Move this blocked time to ${newStaffName} at ${timeText}?`
        : `Move this blocked time to ${timeText}?`
      : oldStaffId !== newStaffId
      ? `Reassign this appointment to ${newStaffName}, at ${timeText}?`
      : `Reschedule this appointment to ${timeText}?`;

    // Use an in-app confirm dialog rather than window.confirm() — on iPad/
    // mobile Safari a confirm() fired from a touch-drag release can return
    // false without ever showing a dialog, silently reverting the drag.
    setPendingDropInfo(dropInfo);
    setDragConfirmMessage(confirmMessage);
  }

  function confirmEventDrop() {
    setDragConfirmMessage(null);
    const dropInfo = pendingDropInfo;
    if (!dropInfo) return;

    // A kiosk device has no personal login — a real staff member must
    // confirm this move with their own PIN before it's saved. Hang on to
    // dropInfo so the PIN modal can either commit the write or, if it's
    // cancelled, revert the event back to where it was dragged from.
    if (isKiosk) {
      setPinFor("drag");
      return;
    }

    setPendingDropInfo(null);
    performEventDrop(dropInfo);
  }

  function cancelEventDrop() {
    setDragConfirmMessage(null);
    pendingDropInfo?.revert();
    setPendingDropInfo(null);
  }

  async function performEventDrop(dropInfo: EventDropArg, confirmedBy?: Staff) {
    setPinFor(null);
    setPendingDropInfo(null);

    const { event } = dropInfo;
    const props = event.extendedProps as { isBlocked?: boolean; blockedId?: string };
    const actor = confirmedBy ?? loggedInStaff;

    // Compare the resource before/after the drop (rather than trusting the
    // time to have changed) so a same-time drag across staff columns still
    // saves the new staff; Month view has no resource columns, so this is
    // always a no-op there.
    const oldStaffId = resourceStaffId(dropInfo.oldEvent);
    const newStaffId = resourceStaffId(event);
    const staffChanged = oldStaffId !== newStaffId;

    const { error } = props.isBlocked
      ? await supabase
          .from("blocked_times")
          .update({
            start_time: event.start?.toISOString(),
            end_time: event.end?.toISOString(),
            ...(staffChanged ? { staff_id: newStaffId } : {}),
          })
          .eq("id", props.blockedId)
      : await supabase
          .from("appointments")
          .update({
            start_time: event.start?.toISOString(),
            end_time: event.end?.toISOString(),
            rescheduled_by: actor?.id ?? null,
            rescheduled_at: new Date().toISOString(),
            ...(staffChanged ? { staff_id: newStaffId } : {}),
          })
          .eq("id", event.id);

    if (error) {
      setError(error.message);
      dropInfo.revert();
      return;
    }

    if (confirmedBy) {
      await logKioskAction({
        staffId: confirmedBy.id,
        action: props.isBlocked ? "blocked_time_move" : "appointment_reschedule_drag",
        recordId: (props.isBlocked ? props.blockedId : event.id) ?? null,
      });
    }

    if (props.isBlocked) {
      loadBlockedTimes();
    } else {
      maybeEmailAboutMove(event, dropInfo.oldEvent);
      // Refresh so extendedProps (staffName etc.) reflect the reassignment
      // instead of staying stale until the next unrelated reload.
      if (staffChanged) loadAppointments();
    }
  }

  function handleEventResize(resizeInfo: EventResizeDoneArg) {
    const { event } = resizeInfo;
    const props = event.extendedProps as { isBlocked?: boolean; blockedId?: string };

    // Same reasoning as the drag handler above: resizing commits straight to
    // the database, so confirm the new length/time before saving it, and
    // snap back to the original size if it's not wanted.
    const confirmMessage = props.isBlocked
      ? `Resize this blocked time? It will now run until ${event.end ? formatAuditDateTime(event.end.toISOString()) : "the new end time"}.`
      : `Reschedule this appointment? It will now run until ${event.end ? formatAuditDateTime(event.end.toISOString()) : "the new end time"}.`;

    // Same in-app confirm dialog as the drag handler, for the same reason —
    // window.confirm() can silently no-op on a touch release.
    setPendingResizeInfo(resizeInfo);
    setResizeConfirmMessage(confirmMessage);
  }

  function confirmEventResize() {
    setResizeConfirmMessage(null);
    const resizeInfo = pendingResizeInfo;
    if (!resizeInfo) return;

    // Same kiosk PIN gating as the drag handler above.
    if (isKiosk) {
      setPinFor("resize");
      return;
    }

    setPendingResizeInfo(null);
    performEventResize(resizeInfo);
  }

  function cancelEventResize() {
    setResizeConfirmMessage(null);
    pendingResizeInfo?.revert();
    setPendingResizeInfo(null);
  }

  async function performEventResize(resizeInfo: EventResizeDoneArg, confirmedBy?: Staff) {
    setPinFor(null);
    setPendingResizeInfo(null);

    const { event } = resizeInfo;
    const props = event.extendedProps as { isBlocked?: boolean; blockedId?: string };
    const actor = confirmedBy ?? loggedInStaff;

    const { error } = props.isBlocked
      ? await supabase
          .from("blocked_times")
          .update({
            start_time: event.start?.toISOString(),
            end_time: event.end?.toISOString(),
          })
          .eq("id", props.blockedId)
      : await supabase
          .from("appointments")
          .update({
            start_time: event.start?.toISOString(),
            end_time: event.end?.toISOString(),
            rescheduled_by: actor?.id ?? null,
            rescheduled_at: new Date().toISOString(),
          })
          .eq("id", event.id);

    if (error) {
      setError(error.message);
      resizeInfo.revert();
      return;
    }

    if (confirmedBy) {
      await logKioskAction({
        staffId: confirmedBy.id,
        action: props.isBlocked ? "blocked_time_resize" : "appointment_reschedule_resize",
        recordId: (props.isBlocked ? props.blockedId : event.id) ?? null,
      });
    }

    if (props.isBlocked) {
      loadBlockedTimes();
    } else {
      maybeEmailAboutMove(event, resizeInfo.oldEvent);
    }
  }

  function renderEventContent(arg: EventContentArg) {
    const props = arg.event.extendedProps as {
      isBlocked?: boolean;
      label?: string | null;
      customerName?: string;
      customerPhone?: string | null;
      services?: ServiceRef[];
      totalPrice?: number | null;
      staffName?: string;
      recurrenceId?: string | null;
      status?: AppointmentStatus;
      birthday?: string | null;
      checkedOutAt?: string | null;
      paymentMethod?: PaymentMethod | null;
    };

    if (props.isBlocked) {
      return (
        <div className="fc-event-custom fc-event-blocked">
          <div className="fc-event-custom-time">{arg.timeText}</div>
          <div className="fc-event-custom-name">{props.label || "Blocked"}</div>
        </div>
      );
    }

    // In Day view the column IS the staff member, so repeating their name on
    // every appointment is redundant — only Month view (where appointments
    // from every staff member sit side by side with no such grouping) shows
    // it.
    const showStaffName = arg.view.type !== "resourceTimeGridDay";

    return (
      <div className="fc-event-custom">
        <div className="fc-event-custom-time">
          {arg.timeText}
          {props.totalPrice != null && (
            <span className="fc-event-custom-price"> · {formatPrice(props.totalPrice)}</span>
          )}
        </div>
        <div className="fc-event-custom-name">
          {props.customerName || "No customer"}
          {props.customerPhone && (
            <span className="fc-event-custom-phone"> · {props.customerPhone}</span>
          )}
          {props.recurrenceId && (
            <span title="Part of a repeating appointment" style={{ marginLeft: 4 }}>
              🔁
            </span>
          )}
          {isBirthdayNear(props.birthday, arg.event.start) && (
            <span title="Birthday coming up — click in for details" style={{ marginLeft: 4 }}>
              🎂
            </span>
          )}
          {props.checkedOutAt && (
            <span
              title={`Checked out (${props.paymentMethod === "bank_transfer" ? "Bank Transfer" : "Cash"})`}
              style={{ marginLeft: 4 }}
            >
              {props.paymentMethod === "bank_transfer" ? "🏦" : "💷"}
            </span>
          )}
          {props.status === "cancelled" && <span className="fc-event-status-badge"> Cancelled</span>}
          {props.status === "no_show" && <span className="fc-event-status-badge"> No-show</span>}
        </div>
        <div className="fc-event-custom-chips">
          {(props.services ?? []).map((svc, i) => (
            <span
              key={svc.id + i}
              className="fc-service-chip"
              style={{
                background: getCategoryColor(svc.category),
                color: getCategoryTextColor(svc.category),
              }}
            >
              {svc.name}
            </span>
          ))}
        </div>
        {showStaffName && props.staffName && (
          <div className="fc-event-custom-staff">{props.staffName}</div>
        )}
      </div>
    );
  }

  // An appointment that has already finished (its end time is in the past)
  // is shown greyed out, on every view, so it's clear at a glance which
  // bookings are done versus still to come.
  function isPastEvent(end: Date | null): boolean {
    return !!end && end.getTime() < nowMs;
  }

  // Day view: one column per staff member who's on shift that day, plus
  // anyone with a booking that day even if their shift isn't (or isn't yet)
  // set up — so a booking never silently disappears for lack of a column —
  // plus an "Unassigned" column if any booking has no staff member set.
  // Someone who's normally scheduled (per their weekly hours) but has a
  // one-off override excluding them today keeps their column too, greyed
  // out, rather than vanishing for the day.
  const dayResources = useMemo(() => {
    const realStaff = staff.filter((s) => s.role !== "kiosk");
    const onShiftIds = new Set(
      realStaff
        .filter((s) => getEffectiveShift(s, currentDate, weeklyShifts, overrides).working)
        .map((s) => s.id)
    );
    const weeklyScheduledIds = new Set(
      realStaff
        .filter((s) => isWeeklyScheduledWorking(s, currentDate, weeklyShifts))
        .map((s) => s.id)
    );
    const appointmentStaffIds = new Set<string>();
    let hasUnassigned = false;
    allEvents.forEach((e) => {
      if (typeof e.start !== "string" || !isSameLocalDate(e.start, currentDate)) return;
      const sid = (e.extendedProps as { staffId?: string | null } | undefined)?.staffId;
      if (sid) appointmentStaffIds.add(sid);
      else hasUnassigned = true;
    });

    type DayResource = {
      id: string;
      title: string;
      order: number;
      businessHours?: { daysOfWeek: number[]; startTime: string; endTime: string } | never[];
      extendedProps: { offToday: boolean };
    };

    const resources: DayResource[] = realStaff
      .filter((s) => onShiftIds.has(s.id) || weeklyScheduledIds.has(s.id) || appointmentStaffIds.has(s.id))
      .map((s, index) => {
        // Shade the hours outside each person's actual shift within their
        // own column — not just whether they're on at all today, but which
        // part of the day — using FullCalendar's per-resource business
        // hours. On shift: shade everything except their start–end window.
        // Off for the whole day: give it a zero-width "business" window
        // (not an empty array — FullCalendar treats an empty array as "no
        // restriction", i.e. the whole day stays unshaded, which is the bug
        // this was reported as) so every hour falls outside it and gets the
        // same shading as the non-working edges of a working day.
        // Explicitly pin daysOfWeek to the single day being shown: FullCalendar
        // defaults businessHours.daysOfWeek to [1,2,3,4,5] (Mon–Fri) when it's
        // left out, so without this, these per-resource hours silently stopped
        // applying at all on a Saturday or Sunday — the whole day rendered as
        // non-business (fully greyed) regardless of the real shift, even for
        // staff who were correctly on shift that day.
        const shift = getEffectiveShift(s, currentDate, weeklyShifts, overrides);
        const businessHours = shift.working
          ? { daysOfWeek: [currentDate.getDay()], startTime: shift.start, endTime: shift.end }
          : { daysOfWeek: [currentDate.getDay()], startTime: "00:00:00", endTime: "00:00:00" };

        return {
          id: s.id,
          title: s.full_name + (!onShiftIds.has(s.id) && weeklyScheduledIds.has(s.id) ? " (Off today)" : ""),
          // A plain array order isn't enough — FullCalendar's resource plugin
          // defaults to sorting columns alphabetically by title unless told
          // to sort by this field instead (see resourceOrder on <FullCalendar>
          // below). realStaff is already in the staff drag-order from the
          // Staff page, so this index just carries that order through.
          order: index,
          businessHours,
          extendedProps: { offToday: !onShiftIds.has(s.id) && weeklyScheduledIds.has(s.id) },
        };
      });

    if (hasUnassigned) {
      // Not tied to any one person's shift, so leave it on its default
      // (uniformly "business") rather than shading it like an off-shift
      // column — it isn't one.
      resources.push({
        id: "unassigned",
        title: "Unassigned",
        order: resources.length,
        extendedProps: { offToday: false },
      });
    }

    return resources;
  }, [staff, weeklyShifts, overrides, allEvents, currentDate]);

  // Week view: which staff rows to show (on shift anywhere in the week, or
  // with a booking anywhere in the week), falling back to every non-kiosk
  // staff member if neither shift data nor bookings narrow it down at all
  // (e.g. shifts haven't been set up yet) — so the grid is never blank.
  const weekStart = startOfWeek(currentDate);
  const weekDays = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)),
    [weekStart]
  );

  const weekGridRows = useMemo(() => {
    const realStaff = staff.filter((s) => s.role !== "kiosk");
    const weekEndExclusive = addDays(weekStart, 7);

    // "Scheduled anywhere this week" includes someone whose only working
    // day(s) this week happen to be overridden off (e.g. a whole week of
    // holiday) — their row stays, with each overridden day's cell showing
    // "Off" (see the Week grid render below), rather than the row itself
    // disappearing.
    const scheduledAnyDay = new Set(
      realStaff
        .filter((s) =>
          weekDays.some(
            (d) =>
              getEffectiveShift(s, d, weeklyShifts, overrides).working ||
              isWeeklyScheduledWorking(s, d, weeklyShifts)
          )
        )
        .map((s) => s.id)
    );

    const hasAppointmentIds = new Set<string>();
    let hasUnassignedAppt = false;
    allEvents.forEach((e) => {
      if (typeof e.start !== "string") return;
      const d = new Date(e.start);
      if (!isWithinInclusive(d, weekStart, weekEndExclusive)) return;
      const sid = (e.extendedProps as { staffId?: string | null } | undefined)?.staffId;
      if (sid) hasAppointmentIds.add(sid);
      else hasUnassignedAppt = true;
    });

    let rows = realStaff.filter((s) => scheduledAnyDay.has(s.id) || hasAppointmentIds.has(s.id));
    if (rows.length === 0) rows = realStaff;

    return { rows, hasUnassignedAppt };
  }, [staff, weeklyShifts, overrides, allEvents, weekStart, weekDays]);

  function eventsForStaffOnDay(staffIdOrNull: string | null, day: Date): EventInput[] {
    return allEvents
      .filter((e) => {
        const sid = (e.extendedProps as { staffId?: string | null } | undefined)?.staffId ?? null;
        return sid === staffIdOrNull;
      })
      .filter((e) => typeof e.start === "string" && isSameLocalDate(e.start, day))
      .sort((a, b) => String(a.start).localeCompare(String(b.start)));
  }

  function cellDefaultStart(day: Date): Date {
    const d = new Date(day);
    d.setHours(9, 0, 0, 0);
    return d;
  }

  // Shared by both of the custom Week grid's rows (per-staff and
  // Unassigned) — one appointment-or-blocked-time entry as a clickable
  // button, since the grid isn't FullCalendar-driven at all.
  function renderWeekGridEvent(e: EventInput) {
    const props = e.extendedProps as {
      isBlocked?: boolean;
      label?: string | null;
      customerName?: string;
      customerPhone?: string | null;
      totalPrice?: number | null;
      recurrenceId?: string | null;
      status?: AppointmentStatus;
      birthday?: string | null;
      checkedOutAt?: string | null;
      paymentMethod?: PaymentMethod | null;
    };
    const evArg = {
      start: e.start ? new Date(e.start as string) : null,
      end: e.end ? new Date(e.end as string) : null,
      extendedProps: e.extendedProps,
    };

    return (
      <button
        type="button"
        key={e.id}
        className={
          "week-grid-event" +
          (props.isBlocked ? " week-grid-event-blocked" : "") +
          (isPastEvent(evArg.end) ? " week-grid-event-past" : "") +
          (props.status === "cancelled" ? " week-grid-event-cancelled" : "") +
          (props.status === "no_show" ? " week-grid-event-no-show" : "") +
          (props.checkedOutAt ? " week-grid-event-checked-out" : "")
        }
        onClick={() =>
          props.isBlocked
            ? openBlockEditFormFromEvent(evArg)
            : openEditFormFromEvent({ id: e.id as string, ...evArg })
        }
      >
        {formatTimeOfDay(new Date(e.start as string))}{" "}
        {props.isBlocked ? (
          props.label || "Blocked"
        ) : (
          <>
            {props.customerName || "No customer"}
            {props.customerPhone && (
              <span className="week-grid-event-phone"> · {props.customerPhone}</span>
            )}
            {props.totalPrice != null && (
              <span className="week-grid-event-price"> · {formatPrice(props.totalPrice)}</span>
            )}
            {props.recurrenceId && <span title="Part of a repeating appointment"> 🔁</span>}
            {isBirthdayNear(props.birthday, evArg.start) && (
              <span title="Birthday coming up — click in for details"> 🎂</span>
            )}
            {props.checkedOutAt && (
              <span
                title={`Checked out (${props.paymentMethod === "bank_transfer" ? "Bank Transfer" : "Cash"})`}
              >
                {" "}
                {props.paymentMethod === "bank_transfer" ? "🏦" : "💷"}
              </span>
            )}
            {props.status === "cancelled" && <span className="week-grid-event-status"> Cancelled</span>}
            {props.status === "no_show" && <span className="week-grid-event-status"> No-show</span>}
          </>
        )}
      </button>
    );
  }

  const totalMinutes = totalDurationFor(serviceIds);
  // Every service is always "available to add" now — booking the same
  // service a second time is exactly what this list is for.
  const availableToAdd = services;
  const trimmedServiceSearch = serviceSearch.trim();
  const searchResults = availableToAdd.filter((s) =>
    s.name.toLowerCase().includes(trimmedServiceSearch.toLowerCase())
  );
  // Nothing typed yet — rather than an empty box waiting for input, show
  // the top couple of services *in each category* (same order as the
  // Services page, i.e. however the salon has them sorted — normally
  // most-booked-first within a category), so every category gets a look-in
  // rather than a flat top-5 overall potentially being swallowed by
  // whichever category happens to sort first.
  const suggestedServices =
    trimmedServiceSearch.length === 0
      ? groupByCategory(availableToAdd).flatMap((g) => g.items.slice(0, 2))
      : null;
  const groupedSearchResults = groupByCategory(suggestedServices ?? searchResults);

  // One entry per booked instance of a service — serviceIds can repeat
  // (the same service booked twice), so each slot gets its own unique id
  // (serviceId + its position) distinct from the underlying service's own
  // id. useDragReorder and the chip list below key everything off that
  // unique slotId; serviceId is what's actually saved to the database.
  const selectedServiceSlots: ServiceSlot[] = serviceIds
    .map((id, i) => {
      const svc = services.find((s) => s.id === id);
      // Falls back to an index-based key only if serviceKeys has somehow
      // fallen out of sync with serviceIds (it shouldn't — every call site
      // that changes one changes the other) — better than crashing.
      const key = serviceKeys[i] ?? `${id}::${i}`;
      return svc ? { ...svc, id: key, serviceId: id } : null;
    })
    .filter((s): s is ServiceSlot => Boolean(s));

  const {
    draggingId: draggingServiceId,
    previewOrder: previewServiceOrder,
    onHandlePointerDown: onServiceHandlePointerDown,
    setRowRef: setServiceRowRef,
  } = useDragReorder(selectedServiceSlots, handleServicesReorder);
  const displaySelectedServices = previewServiceOrder ?? selectedServiceSlots;

  // The Frequency/Ends/Number-of-appointments fields, shared between
  // "Repeat this appointment" (new, or turning a plain appointment into a
  // series) and "Change repeat settings" (an already-repeating appointment).
  function renderRepeatFrequencyFields() {
    return (
      <>
        <div className="field">
          <label>Frequency</label>
          <select
            value={repeatFrequency}
            onChange={(e) => setRepeatFrequency(e.target.value as RepeatFrequency)}
          >
            {REPEAT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label>Ends</label>
          <select
            value={repeatEndMode}
            onChange={(e) => setRepeatEndMode(e.target.value as "count" | "noEnd")}
          >
            <option value="count">After a number of appointments</option>
            <option value="noEnd">No end date</option>
          </select>
        </div>
        {repeatEndMode === "count" && (
          <div className="field">
            <label>Number of appointments</label>
            <input
              type="number"
              min={2}
              max={MAX_OCCURRENCES}
              value={repeatCount}
              onChange={(e) => setRepeatCount(Number(e.target.value))}
            />
          </div>
        )}
      </>
    );
  }

  const appointmentForm = (
    <form onSubmit={handleSave}>
      <div className="form-grid-2">
        <div className="field">
          <label>Staff</label>
          <select value={staffId} onChange={(e) => setStaffId(e.target.value)}>
            <option value="">— none —</option>
            {staff.map((s) => (
              <option key={s.id} value={s.id}>
                {s.full_name}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label>Customer</label>
          {customerId && selectedCustomerName ? (
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span style={{ flex: 1 }}>
                <button
                  type="button"
                  className="customer-name-link"
                  onClick={openCustomerHistory}
                  title="See this customer's upcoming appointments"
                >
                  {selectedCustomerName}
                </button>
                {selectedCustomerPhone && (
                  <span style={{ color: "#888", marginLeft: 6 }}>· {selectedCustomerPhone}</span>
                )}
              </span>
              <button
                type="button"
                onClick={() => {
                  setCustomerId("");
                  setSelectedCustomerName("");
                  setSelectedCustomerPhone("");
                  setSelectedCustomerEmail("");
                  setSelectedCustomerOptOut(false);
                  setSelectedCustomerPatchTestAt(null);
                  setSelectedCustomerBirthday(null);
                  setCustomerSearch("");
                  setCustomerSearchResults([]);
                }}
              >
                Change
              </button>
            </div>
          ) : (
            <div style={{ position: "relative" }}>
              <input
                type="text"
                placeholder="Search customers (name, email or phone)…"
                value={customerSearch}
                onChange={(e) => setCustomerSearch(e.target.value)}
              />
              {customerSearch.trim().length > 0 && customerSearch.trim().length < 2 && (
                <p className="search-hint" style={{ margin: "4px 2px 0" }}>
                  Keep typing — at least 2 characters.
                </p>
              )}
              {customerSearch.trim().length >= 2 && (
                <div className="service-search-results">
                  {customerSearchLoading ? (
                    <p className="search-hint">Searching…</p>
                  ) : customerSearchResults.length === 0 ? (
                    <>
                      <p className="search-hint">No matching customers.</p>
                      <button
                        type="button"
                        className="service-search-result"
                        onClick={handleAddCustomerFromSearch}
                      >
                        + Add &ldquo;{customerSearch.trim()}&rdquo; as a new customer
                      </button>
                    </>
                  ) : (
                    customerSearchResults.map((c) => (
                      <button
                        type="button"
                        key={c.id}
                        className="service-search-result"
                        disabled={c.blocked}
                        title={c.blocked ? "This customer is blocked and can't be booked in" : undefined}
                        style={c.blocked ? { opacity: 0.5, cursor: "not-allowed" } : undefined}
                        onClick={() => {
                          // Belt-and-braces alongside the database trigger
                          // (migration 027) — blocked customers shouldn't
                          // be selectable here at all, but this stops a
                          // click doing anything even if that ever
                          // changes.
                          if (c.blocked) return;
                          setCustomerId(c.id);
                          setSelectedCustomerName(customerFullName(c));
                          setSelectedCustomerPhone(c.phone ?? "");
                          setSelectedCustomerEmail(c.email ?? "");
                          setSelectedCustomerOptOut(c.contact_opt_out);
                          setSelectedCustomerPatchTestAt(c.patch_test_at);
                          setSelectedCustomerBirthday(c.birthday);
                          setCustomerSearch("");
                          setCustomerSearchResults([]);
                        }}
                      >
                        {customerFullName(c)}
                        {c.phone && <span style={{ color: "#888" }}> · {c.phone}</span>}
                        {c.blocked && <span style={{ color: "#c0392b", fontWeight: 700 }}> · Blocked</span>}
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
          )}
          {customerId && selectedCustomerName && birthdayNote() && (
            <p style={{ margin: "6px 0 0", fontSize: 13, color: "#8a6d00" }}>{birthdayNote()}</p>
          )}
        </div>

        <div className="field" style={{ gridColumn: "1 / -1" }}>
          <label>Services</label>

          {selectedServiceSlots.length > 0 && (
            <div className="service-drag-list" style={{ border: "1px solid #ddd", borderRadius: 6 }}>
              {displaySelectedServices.map((svc) => {
                // Looked up by the slot's own unique id, not serviceId —
                // the same service can appear more than once in this list,
                // so matching on serviceId would always hit the first one.
                const index = selectedServiceSlots.findIndex((s) => s.id === svc.id);
                return (
                  <div
                    key={svc.id}
                    ref={(el) => setServiceRowRef(svc.id, el)}
                    className={
                      "service-drag-row" + (draggingServiceId === svc.id ? " dragging" : "")
                    }
                  >
                    <span
                      className="drag-handle"
                      onPointerDown={(e) => onServiceHandlePointerDown(e, svc.id)}
                      onContextMenu={(e) => e.preventDefault()}
                    >
                      ⠿
                    </span>
                    <span
                      className="service-color-dot"
                      style={{ background: getCategoryColor(svc.category) }}
                    />
                    <span className="service-order-name">
                      {svc.name} ({svc.duration_minutes}m)
                    </span>
                    <button
                      type="button"
                      onClick={() => handleRemoveService(index)}
                      title="Remove"
                      style={{
                        color: "#c0392b",
                        border: "1px solid #ddd",
                        background: "#fff",
                        borderRadius: 4,
                        width: 26,
                        height: 26,
                        cursor: "pointer",
                      }}
                    >
                      ×
                    </button>
                  </div>
                );
              })}
            </div>
          )}
          {selectedServiceSlots.length > 1 && (
            <p style={{ fontSize: 12, color: "#888", marginTop: 4 }}>
              Drag ⠿ to reorder how these show on this booking.
            </p>
          )}

          <div style={{ position: "relative", marginTop: 8 }}>
            <input
              type="text"
              placeholder="Search services to add…"
              value={serviceSearch}
              onChange={(e) => setServiceSearch(e.target.value)}
              onFocus={() => setServiceFieldFocused(true)}
              onBlur={() => setTimeout(() => setServiceFieldFocused(false), 150)}
            />
            {serviceFieldFocused && availableToAdd.length > 0 && (
              <div className="service-search-results">
                {suggestedServices && availableToAdd.length > suggestedServices.length && (
                  <p className="search-hint" style={{ margin: "0 0 4px" }}>
                    Most common — type to search the rest
                  </p>
                )}
                {groupedSearchResults.length === 0 ? (
                  <p className="search-hint">No matching services.</p>
                ) : (
                  groupedSearchResults.map((group) => (
                    <div key={group.category}>
                      <div className="service-group-header">{group.category}</div>
                      {group.items.map((sv) => (
                        <button
                          type="button"
                          key={sv.id}
                          className="service-search-result"
                          onClick={() => handleAddService(sv.id)}
                        >
                          <span
                            className="service-color-dot"
                            style={{ background: getCategoryColor(sv.category) }}
                          />
                          <span>
                            {sv.name} ({sv.duration_minutes}m)
                          </span>
                        </button>
                      ))}
                    </div>
                  ))
                )}
              </div>
            )}
          </div>

          {totalMinutes > 0 && (
            <p style={{ fontSize: 12, color: "#666", marginTop: 6 }}>
              Total duration: {totalMinutes} min (end time auto-set)
            </p>
          )}
        </div>

        <div className="field">
          <label>Start</label>
          <input
            type="datetime-local"
            lang="en-US"
            value={start}
            onChange={(e) => handleStartChange(e.target.value)}
            required
          />
        </div>
        <div className="field">
          <label>
            End{" "}
            <span style={{ fontWeight: 400, color: "#888" }}>
              {totalMinutes > 0 ? "(auto-set from selected services)" : ""}
            </span>
          </label>
          <input
            type="datetime-local"
            lang="en-US"
            value={end}
            onChange={(e) => setEnd(e.target.value)}
            required
          />
        </div>
      </div>

      {editingId && editingStatus !== "booked" && editingStatusChangedAt && (
        <p style={{ fontSize: 13, color: "#888", marginTop: 10, marginBottom: 0 }}>
          {editingStatus === "cancelled" ? "Cancelled" : "Marked as a no-show"} by{" "}
          {editingStatusChangedByName ?? "someone no longer on staff"} on{" "}
          {formatAuditDateTime(editingStatusChangedAt)}
        </p>
      )}
      {editingId && editingRescheduledAt && (
        <p style={{ fontSize: 13, color: "#888", marginTop: 4, marginBottom: 0 }}>
          Last rescheduled by {editingRescheduledByName ?? "someone no longer on staff"} on{" "}
          {formatAuditDateTime(editingRescheduledAt)}
        </p>
      )}

      {editingId && editingRecurrenceId ? (
        <div style={{ marginTop: 10 }}>
          <p style={{ fontSize: 13, color: "#666", marginBottom: changeRepeatSettings ? 8 : 0 }}>
            🔁 Part of a repeating appointment
            {editingRecurrenceLabel ? ` (${editingRecurrenceLabel})` : ""}. Saving or cancelling will
            ask whether to apply it to just this occurrence or to this and every later one too.
          </p>
          {!changeRepeatSettings ? (
            <button
              type="button"
              onClick={() => {
                const parsed = parseRecurrenceLabel(editingRecurrenceLabel);
                setRepeatFrequency(parsed.frequency);
                setRepeatEndMode(parsed.endMode);
                setChangeRepeatSettings(true);
              }}
              style={{ fontSize: 13 }}
            >
              Change repeat settings…
            </button>
          ) : (
            <div
              className="form-grid-2"
              style={{ marginTop: 8, padding: 10, background: "#f7f7f7", borderRadius: 6 }}
            >
              {renderRepeatFrequencyFields()}
              <p style={{ gridColumn: "1 / -1", fontSize: 12, color: "#888", margin: 0 }}>
                Saving replaces every later appointment in the series (this occurrence onward) with
                a fresh set on this new schedule. Anything already passed is left untouched.
              </p>
              <button
                type="button"
                onClick={() => setChangeRepeatSettings(false)}
                style={{ gridColumn: "1 / -1", justifySelf: "start" }}
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="field" style={{ marginTop: 10 }}>
          <label style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <input
              type="checkbox"
              checked={repeatEnabled}
              onChange={(e) => setRepeatEnabled(e.target.checked)}
            />
            Repeat this appointment
          </label>
          {repeatEnabled && (
            <div
              className="form-grid-2"
              style={{
                marginTop: 8,
                padding: 10,
                background: "#f7f7f7",
                borderRadius: 6,
              }}
            >
              {renderRepeatFrequencyFields()}
              <p style={{ gridColumn: "1 / -1", fontSize: 12, color: "#888", margin: 0 }}>
                {repeatEndMode === "noEnd" ? (
                  <>
                    No end date books out the next{" "}
                    {NO_END_OCCURRENCE_COUNT[repeatFrequency]}{" "}
                    appointments (roughly 2 years),{" "}
                    {REPEAT_OPTIONS.find((o) => o.value === repeatFrequency)?.label.toLowerCase()} —
                    there's no such thing as a truly infinite series, so if it's still going after
                    that, just repeat it again from the last booked date.
                  </>
                ) : (
                  <>
                    Creates {Math.max(2, Math.min(MAX_OCCURRENCES, Math.round(repeatCount || 2)))}{" "}
                    appointments in total,{" "}
                    {REPEAT_OPTIONS.find((o) => o.value === repeatFrequency)?.label.toLowerCase()},
                    starting at the time above.
                  </>
                )}{" "}
                Each one can be edited or deleted individually afterwards.
              </p>
            </div>
          )}
        </div>
      )}

      {error && <p className="error-text">{error}</p>}
      <div style={{ display: "flex", gap: 10, alignItems: "center", marginTop: 12, flexWrap: "wrap" }}>
        <button type="submit" className="primary">
          {editingId ? "Save changes" : "Save appointment"}
        </button>
        {editingId && editingStatus !== "booked" && (
          <button type="button" onClick={handleMarkBooked} style={{ color: "#2e7d32" }}>
            Mark booked
          </button>
        )}
        {editingId && editingStatus === "booked" && (
          <button type="button" onClick={handleCancelAppointment} style={{ color: "#b35c00" }}>
            Cancel appointment
          </button>
        )}
        {editingId && editingStatus === "booked" && isEditingStartInPast() && (
          <button type="button" onClick={handleNoShow} style={{ color: "#b35c00" }}>
            No show
          </button>
        )}
        {editingId && editingStatus === "booked" && !editingCheckedOutAt && (
          <button type="button" onClick={handleCheckout} style={{ color: "#2e7d32" }}>
            Check out
          </button>
        )}
        {editingId && editingCheckedOutAt && (
          <button type="button" onClick={handleUndoCheckout} style={{ color: "#b35c00" }}>
            Undo checkout
          </button>
        )}
        {editingId && isAdmin && (
          <button type="button" onClick={handleDelete} style={{ color: "#c0392b" }}>
            Delete appointment
          </button>
        )}
        {editingId && editingCheckedOutAt && (
          <span style={{ fontSize: 12, color: "#888" }}>
            Checked out ({editingPaymentMethod === "bank_transfer" ? "Bank Transfer" : "Cash"}) by{" "}
            {editingCheckedOutByName ?? "someone"} on {formatAuditDateTime(editingCheckedOutAt)}
          </span>
        )}
      </div>
    </form>
  );

  const isDayView = viewMode === "day";

  // Whether the calendar is already showing today — so the Today button can
  // say so instead of sitting there as if it still does something useful.
  const now = new Date();
  const isOnToday =
    currentDate.getFullYear() === now.getFullYear() &&
    currentDate.getMonth() === now.getMonth() &&
    currentDate.getDate() === now.getDate();

  return (
    // Day view fills the viewport and scrolls its own time grid internally
    // (via FullCalendar's height="100%" + scrollTime) instead of growing the
    // whole page — the wrapper is exactly 100vh (NavBar included) so nothing
    // overflows it, and `.calendar-day-card` below is the flex child that
    // actually stretches and scrolls. Month/Week keep the normal page flow.
    <div style={isDayView ? { display: "flex", flexDirection: "column", height: "100vh", overflow: "hidden" } : undefined}>
      <NavBar />
      <div
        className="page calendar-compact"
        style={
          isDayView
            ? {
                maxWidth: "none",
                // The base .page class sets `margin: 0 auto` — fine for an
                // ordinary block, but inside this flex column it makes the
                // page shrink to its content width and center itself rather
                // than stretch, since cross-axis auto margins win over
                // flexbox's default stretch. Cancel it out and stretch
                // explicitly.
                margin: 0,
                width: "100%",
                flex: "1 1 auto",
                minHeight: 0,
                display: "flex",
                flexDirection: "column",
                overflow: "hidden",
              }
            : { maxWidth: "none" }
        }
      >
        <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 10 }}>
          {blockSelectMode && (
            <span style={{ color: "#666", fontSize: 13 }}>
              Click and drag on a staff&rsquo;s column to block that time…
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              // In Day view, drag-select is the whole point of this button
              // (see handleBlockTimeSelect) — toggle the mode on/off rather
              // than opening the blank form immediately. Month/Week views
              // have no per-staff lanes to drag in, so they keep the
              // original behaviour of opening a blank form to fill in by
              // hand.
              if (isDayView) {
                setBlockSelectMode((on) => !on);
              } else {
                openNewBlockForm();
              }
            }}
          >
            {isDayView && blockSelectMode ? "Cancel blocking" : "Block time"}
          </button>
          <button className="primary" onClick={() => openNewForm()}>
            New appointment
          </button>
        </div>

        {error && (
          // A failed save needs to be visible wherever it happens — not just
          // inside the appointment/block-time forms below (the only other
          // two places `error` was rendered). A drag or resize save fails
          // with neither form open, so without this banner that failure was
          // completely invisible: the event would revert to its old spot
          // with no explanation at all, looking like a silent, random bug.
          <p className="error-text" style={{ display: "flex", alignItems: "center", gap: 10, margin: "8px 0" }}>
            {error}
            <button type="button" onClick={() => setError(null)}>
              Dismiss
            </button>
          </p>
        )}

        {formOpen && (
          <Modal
            title={
              !editingId
                ? "New appointment"
                : editingStatus === "cancelled"
                ? "Edit appointment (Cancelled)"
                : editingStatus === "no_show"
                ? "Edit appointment (No-show)"
                : "Edit appointment"
            }
            onClose={closeForm}
            className="appointment-modal"
          >
            {appointmentForm}
          </Modal>
        )}

        {blockFormOpen && (
          <Modal
            title={editingBlockId ? "Edit blocked time" : "Block time"}
            onClose={closeBlockForm}
          >
            <form onSubmit={handleBlockSave}>
              <div className="field">
                <label>Staff</label>
                <select value={blockStaffId} onChange={(e) => setBlockStaffId(e.target.value)}>
                  <option value="">— unassigned —</option>
                  {staff.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.full_name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="form-grid-2">
                <div className="field">
                  <label>Start</label>
                  <input
                    type="datetime-local"
                    lang="en-US"
                    value={blockStart}
                    onChange={(e) => setBlockStart(e.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label>End</label>
                  <input
                    type="datetime-local"
                    lang="en-US"
                    value={blockEnd}
                    onChange={(e) => setBlockEnd(e.target.value)}
                    required
                  />
                </div>
              </div>
              <div className="field">
                <label>Label</label>
                <input
                  ref={blockLabelInputRef}
                  type="text"
                  placeholder="e.g. Lunch, Admin time, Holiday…"
                  value={blockLabel}
                  onChange={(e) => setBlockLabel(e.target.value)}
                />
              </div>
              {error && <p className="error-text">{error}</p>}
              <div style={{ display: "flex", justifyContent: "space-between", marginTop: 10 }}>
                <div style={{ display: "flex", gap: 10 }}>
                  <button type="submit" className="primary">
                    {editingBlockId ? "Save" : "Add"}
                  </button>
                  <button type="button" onClick={closeBlockForm}>
                    Cancel
                  </button>
                </div>
                {editingBlockId && (
                  <button type="button" onClick={handleBlockDelete} style={{ color: "#c0392b" }}>
                    Remove
                  </button>
                )}
              </div>
            </form>
          </Modal>
        )}

        {addCustomerOpen && (
          <Modal title="Add a new customer" onClose={closeAddCustomerPopup}>
            <form onSubmit={handleAddCustomerSubmit}>
              <div className="form-grid-2">
                <div className="field">
                  <label>First name</label>
                  <input
                    type="text"
                    value={newCustomerFirst}
                    onChange={(e) => setNewCustomerFirst(e.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label>Last name</label>
                  <input
                    type="text"
                    value={newCustomerLast}
                    onChange={(e) => setNewCustomerLast(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>Phone</label>
                  <input
                    type="text"
                    value={newCustomerPhone}
                    onChange={(e) => setNewCustomerPhone(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>Email</label>
                  <input
                    type="email"
                    value={newCustomerEmail}
                    onChange={(e) => setNewCustomerEmail(e.target.value)}
                  />
                </div>
                <div className="field" style={{ gridColumn: "1 / -1" }}>
                  <label>Notes</label>
                  <textarea
                    value={newCustomerNotes}
                    onChange={(e) => setNewCustomerNotes(e.target.value)}
                    rows={2}
                  />
                </div>
              </div>
              <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                <button type="submit" className="primary">
                  Add customer
                </button>
                <button type="button" onClick={closeAddCustomerPopup}>
                  Cancel
                </button>
              </div>
            </form>
          </Modal>
        )}

        {dragConfirmMessage && (
          <Modal title="Confirm move" onClose={cancelEventDrop}>
            <p style={{ color: "#444" }}>{dragConfirmMessage}</p>
            <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
              <button type="button" className="primary" onClick={confirmEventDrop}>
                Confirm
              </button>
              <button type="button" onClick={cancelEventDrop}>
                Cancel
              </button>
            </div>
          </Modal>
        )}

        {resizeConfirmMessage && (
          <Modal title="Confirm resize" onClose={cancelEventResize}>
            <p style={{ color: "#444" }}>{resizeConfirmMessage}</p>
            <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
              <button type="button" className="primary" onClick={confirmEventResize}>
                Confirm
              </button>
              <button type="button" onClick={cancelEventResize}>
                Cancel
              </button>
            </div>
          </Modal>
        )}

        {repeatClashes && repeatClashes.length > 0 && (
          <Modal
            title={`${repeatClashes.length} clash${repeatClashes.length === 1 ? "" : "es"} in this repeat booking`}
            onClose={() => setRepeatClashes(null)}
          >
            <p style={{ color: "#444" }}>
              The repeat appointment was booked, but {repeatClashes.length === 1 ? "one occurrence" : "these occurrences"}{" "}
              clash{repeatClashes.length === 1 ? "es" : ""} with an existing booking for the same staff member:
            </p>
            <ul style={{ margin: "8px 0 0", paddingLeft: 20 }}>
              {repeatClashes.map((c, i) => (
                <li key={i} style={{ marginBottom: 8 }}>
                  <strong>
                    {new Date(c.occurrenceStart).toLocaleDateString("en-GB", {
                      weekday: "short",
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                    })}
                    , {formatTimeOfDay(new Date(c.occurrenceStart))}–
                    {formatTimeOfDay(new Date(c.occurrenceEnd))}
                  </strong>{" "}
                  clashes with {c.withCustomerName} ({formatTimeOfDay(new Date(c.withStart))}–
                  {formatTimeOfDay(new Date(c.withEnd))})
                </li>
              ))}
            </ul>
            <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
              <button type="button" className="primary" onClick={() => setRepeatClashes(null)}>
                OK
              </button>
            </div>
          </Modal>
        )}

        {pinFor && (
          <PinConfirmModal
            onConfirm={(staff) => {
              if (pinFor === "save") return void performSave(pendingEditScope, staff);
              if (pinFor === "save_repeat_change") return void performRepeatSettingsChange(staff);
              if (pinFor === "delete") return void performDelete(pendingDeleteScope, staff);
              if (pinFor === "cancel") return void performCancel(pendingCancelScope, staff);
              if (pinFor === "no_show") return void performNoShow(staff);
              if (pinFor === "mark_booked") return void performMarkBooked(staff);
              if (pinFor === "checkout")
                return void (pendingCheckoutMethod && performCheckout(pendingCheckoutMethod, staff));
              if (pinFor === "undo_checkout") return void performUndoCheckout(staff);
              if (pinFor === "drag")
                return void (pendingDropInfo && performEventDrop(pendingDropInfo, staff));
              if (pinFor === "resize")
                return void (pendingResizeInfo && performEventResize(pendingResizeInfo, staff));
              if (pinFor === "block_save") return void performBlockSave(staff);
              if (pinFor === "block_delete") return void performBlockDelete(staff);
              return void performAddCustomer(staff);
            }}
            onCancel={() => {
              // Dragging/resizing already moved the event in the UI before
              // the PIN prompt appeared — cancelling must snap it back.
              if (pinFor === "drag") pendingDropInfo?.revert();
              if (pinFor === "resize") pendingResizeInfo?.revert();
              setPinFor(null);
              setPendingDropInfo(null);
              setPendingResizeInfo(null);
              setPendingCheckoutMethod(null);
            }}
          />
        )}

        {checkoutChoiceOpen && (
          <Modal title="Check out" onClose={() => setCheckoutChoiceOpen(false)}>
            <p style={{ color: "#444" }}>How did the customer pay?</p>
            <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 10 }}>
              <button type="button" className="primary" onClick={() => chooseCheckoutMethod("cash")}>
                Cash
              </button>
              <button type="button" className="primary" onClick={() => chooseCheckoutMethod("bank_transfer")}>
                Bank Transfer
              </button>
              <button type="button" onClick={() => setCheckoutChoiceOpen(false)}>
                Cancel
              </button>
            </div>
          </Modal>
        )}

        {deleteChoiceOpen && (
          <Modal title="Delete repeating appointment" onClose={() => setDeleteChoiceOpen(false)}>
            <p style={{ color: "#444" }}>
              This appointment is part of a repeating series
              {editingRecurrenceLabel ? ` (${editingRecurrenceLabel})` : ""}. What would you like to
              delete?
            </p>
            <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 10 }}>
              <button type="button" className="primary" onClick={() => chooseDeleteScope("one")}>
                Just this appointment
              </button>
              <button
                type="button"
                onClick={() => chooseDeleteScope("following")}
                style={{ color: "#b35c00" }}
              >
                This and every later appointment in the series
              </button>
              <button
                type="button"
                onClick={() => chooseDeleteScope("series")}
                style={{ color: "#c0392b" }}
              >
                Every appointment in the series, past and future
              </button>
              <button type="button" onClick={() => setDeleteChoiceOpen(false)}>
                Cancel
              </button>
            </div>
            <p style={{ fontSize: 12, color: "#888", marginTop: 10 }}>
              "This and every later appointment" leaves anything already passed untouched.
            </p>
          </Modal>
        )}

        {editScopeOpen && (
          <Modal title="Save repeating appointment" onClose={() => setEditScopeOpen(false)}>
            <p style={{ color: "#444" }}>
              This appointment is part of a repeating series
              {editingRecurrenceLabel ? ` (${editingRecurrenceLabel})` : ""}. Apply these changes to:
            </p>
            <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 10 }}>
              <button type="button" className="primary" onClick={() => chooseEditScope("one")}>
                Just this appointment
              </button>
              <button type="button" onClick={() => chooseEditScope("following")}>
                This and every later appointment in the series
              </button>
              <button type="button" onClick={() => setEditScopeOpen(false)}>
                Cancel
              </button>
            </div>
            <p style={{ fontSize: 12, color: "#888", marginTop: 10 }}>
              Each later appointment keeps its own date — only the time of day, staff and services
              carry across. Appointments that have already passed are never changed.
            </p>
          </Modal>
        )}

        {cancelScopeOpen && (
          <Modal title="Cancel repeating appointment" onClose={() => setCancelScopeOpen(false)}>
            <p style={{ color: "#444" }}>
              This appointment is part of a repeating series
              {editingRecurrenceLabel ? ` (${editingRecurrenceLabel})` : ""}. What would you like to
              cancel?
            </p>
            <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 10 }}>
              <button type="button" className="primary" onClick={() => chooseCancelScope("one")}>
                Just this appointment
              </button>
              <button
                type="button"
                onClick={() => chooseCancelScope("following")}
                style={{ color: "#b35c00" }}
              >
                This and every later appointment in the series
              </button>
              <button type="button" onClick={() => setCancelScopeOpen(false)}>
                Cancel
              </button>
            </div>
            <p style={{ fontSize: 12, color: "#888", marginTop: 10 }}>
              Appointments that have already passed are never touched.
            </p>
          </Modal>
        )}

        {customerHistoryOpen && (
          <Modal
            title={`Upcoming for ${selectedCustomerName}`}
            onClose={() => setCustomerHistoryOpen(false)}
          >
            {customerHistoryLoading ? (
              <p>Loading…</p>
            ) : customerHistoryError ? (
              <p className="error-text">{customerHistoryError}</p>
            ) : customerHistoryAppointments.length === 0 ? (
              <p style={{ color: "#888" }}>No other upcoming appointments.</p>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {customerHistoryAppointments.map((appt) => (
                  <div key={appt.id} style={{ borderBottom: "1px solid #eee", paddingBottom: 8 }}>
                    <div style={{ fontWeight: 600 }}>
                      {new Date(appt.start_time).toLocaleDateString("en-GB", {
                        weekday: "short",
                        day: "2-digit",
                        month: "short",
                        year: "numeric",
                      })}{" "}
                      at{" "}
                      {formatTimeOfDay(new Date(appt.start_time))}
                      {appt.recurrenceId && (
                        <span title="Part of a repeating appointment"> 🔁</span>
                      )}
                    </div>
                    <div style={{ color: "#666", fontSize: 13 }}>
                      {appt.serviceNames.length > 0
                        ? summarizeServiceNames(appt.serviceNames)
                        : "No services"}
                      {appt.staffName && ` · with ${appt.staffName}`}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Modal>
        )}

        <div
          className="calendar-view-toggle"
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 10,
            margin: "8px 0",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <button type="button" onClick={() => shiftCurrentDate(-1)} title="Previous">
              ‹
            </button>
            <button
              type="button"
              onClick={goToday}
              disabled={isOnToday}
              className={isOnToday ? "active-view" : undefined}
              title={isOnToday ? "Already showing today" : undefined}
            >
              Today
            </button>
            <button type="button" onClick={() => shiftCurrentDate(1)} title="Next">
              ›
            </button>
            <span style={{ position: "relative", display: "inline-flex" }}>
              <button
                type="button"
                onClick={openDatePicker}
                title="Jump to a date"
                aria-label="Jump to a date"
              >
                📅
              </button>
              {/* The native date input itself stays invisible — only the
                 calendar icon button above is shown, so the date isn't shown
                 here as well as in the title just after it. It's sized and
                 positioned to exactly cover the button (rather than being
                 zero-size/pointer-events:none) and left genuinely tappable,
                 so a real tap lands directly on the input itself rather than
                 only on the button with openDatePicker() reaching it
                 secondhand — iOS Safari won't open the native date picker
                 from a synthetic .click()/showPicker() call on an input that
                 was never itself actually interacted with, only from a real
                 tap/click on the input. Desktop browsers (which do accept
                 the synthetic call, via the button's onClick above) still
                 work exactly as before; this just adds the direct-tap path
                 iOS needs, without changing how it looks or behaves for
                 anyone not on iOS. */}
              <input
                ref={dateInputRef}
                type="date"
                value={toLocalDateValue(currentDate)}
                onChange={(e) => goToDate(e.target.value)}
                tabIndex={-1}
                aria-hidden="true"
                style={{
                  position: "absolute",
                  inset: 0,
                  width: "100%",
                  height: "100%",
                  padding: 0,
                  border: "none",
                  opacity: 0,
                  cursor: "pointer",
                }}
              />
            </span>
            <span style={{ fontWeight: 600, marginLeft: 8 }}>{viewTitle()}</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            {viewMode === "day" && (
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ fontSize: 13, color: "#666" }}>Zoom: {zoomMinutes} min</span>
                <button
                  type="button"
                  onClick={zoomOut}
                  disabled={zoomMinutes === ZOOM_LEVELS[0]}
                  title="Zoom out"
                >
                  −
                </button>
                <button
                  type="button"
                  onClick={zoomIn}
                  disabled={zoomMinutes === ZOOM_LEVELS[ZOOM_LEVELS.length - 1]}
                  title="Zoom in"
                >
                  +
                </button>
              </div>
            )}
            <div style={{ display: "flex", gap: 6 }}>
              <button
                type="button"
                className={viewMode === "month" ? "active-view" : undefined}
                onClick={() => changeView("month")}
              >
                Month
              </button>
              <button
                type="button"
                className={viewMode === "week" ? "active-view" : undefined}
                onClick={() => changeView("week")}
              >
                Week
              </button>
              <button
                type="button"
                className={viewMode === "day" ? "active-view" : undefined}
                onClick={() => changeView("day")}
              >
                Day
              </button>
            </div>
          </div>
        </div>

        <div
          className={isDayView ? "card calendar-day-card" : "card"}
          style={{
            // Normally pan-y: the browser handles vertical scrolling itself
            // and horizontal drags are left to the swipe-to-change-day
            // handlers above. While drawing a blocked time (Day view only),
            // that same vertical drag needs to reach FullCalendar's own
            // touch handling instead — pan-y would otherwise have the
            // browser treat it as a scroll before FullCalendar ever sees
            // the gesture, which is why dragging to block time didn't work
            // on a phone/tablet. "none" hands all touch gestures to JS for
            // the moment block-select mode is on; it reverts to pan-y as
            // soon as a block is drawn (or the mode is cancelled).
            touchAction: isDayView && blockSelectMode ? "none" : "pan-y",
            ...(isDayView
              ? { flex: "1 1 auto", minHeight: 0, display: "flex", flexDirection: "column", overflow: "hidden" }
              : undefined),
          }}
          onTouchStart={handleCalendarTouchStart}
          onTouchEnd={handleCalendarTouchEnd}
        >
          {!prefsReady ? (
            <p>Loading…</p>
          ) : viewMode === "week" ? (
            <div style={{ overflowX: "auto", touchAction: "pan-y" }}>
              <table className="week-grid-table">
                <thead>
                  <tr>
                    <th style={{ whiteSpace: "nowrap" }}>Staff</th>
                    {weekDays.map((d) => (
                      <th key={d.toISOString()} style={{ minWidth: 150 }}>
                        <div>{DAY_NAMES_SHORT[d.getDay()]}</div>
                        <div style={{ fontWeight: 400, fontSize: 12, color: "#888" }}>
                          {d.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {weekGridRows.rows.map((s) => (
                    <tr key={s.id}>
                      <td style={{ fontWeight: 600, verticalAlign: "top", whiteSpace: "nowrap" }}>
                        {s.full_name}
                      </td>
                      {weekDays.map((day) => {
                        const shift = getEffectiveShift(s, day, weeklyShifts, overrides);
                        const dayEvents = eventsForStaffOnDay(s.id, day);
                        return (
                          <td
                            key={day.toISOString()}
                            style={{
                              verticalAlign: "top",
                              background: shift.working ? undefined : "#fafafa",
                            }}
                          >
                            <div style={{ fontSize: 11, color: "#999", marginBottom: 4 }}>
                              {shift.working
                                ? `${formatTimeLabel(shift.start)}–${formatTimeLabel(shift.end)}`
                                : shift.source === "holiday"
                                ? `Off (${shift.holidayName})`
                                : "Off"}
                            </div>
                            {dayEvents.map((e) => renderWeekGridEvent(e))}
                            <div style={{ display: "flex", gap: 4 }}>
                              <button
                                type="button"
                                className="week-grid-add"
                                onClick={() => openNewForm(cellDefaultStart(day), s.id)}
                              >
                                + Add
                              </button>
                              <button
                                type="button"
                                className="week-grid-add"
                                onClick={() => openNewBlockForm(cellDefaultStart(day), s.id)}
                              >
                                + Block
                              </button>
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                  {weekGridRows.hasUnassignedAppt && (
                    <tr>
                      <td style={{ fontWeight: 600, verticalAlign: "top", color: "#888" }}>
                        Unassigned
                      </td>
                      {weekDays.map((day) => {
                        const dayEvents = eventsForStaffOnDay(null, day);
                        return (
                          <td key={day.toISOString()} style={{ verticalAlign: "top" }}>
                            {dayEvents.map((e) => renderWeekGridEvent(e))}
                          </td>
                        );
                      })}
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          ) : (
            // Day view needs its own flex-sized wrapper so FullCalendar's
            // height="100%" has a real height to fill (and scroll within) —
            // "100%" of an auto-height parent resolves to nothing.
            <div style={isDayView ? { flex: "1 1 auto", minHeight: 0, position: "relative" } : undefined}>
              <FullCalendar
                key={viewMode}
                ref={calendarRef}
                plugins={[
                  dayGridPlugin,
                  timeGridPlugin,
                  interactionPlugin,
                  resourcePlugin,
                  resourceTimeGridPlugin,
                ]}
                initialView={viewMode === "month" ? "dayGridMonth" : "resourceTimeGridDay"}
                initialDate={currentDate}
                headerToolbar={false}
                resources={viewMode === "day" ? dayResources : undefined}
                // FullCalendar's resource plugin otherwise defaults to
                // sorting columns alphabetically by title, overriding the
                // staff order we hand it (set by dragging on the Staff
                // page) — sort by our own explicit "order" field instead.
                resourceOrder="order"
                resourceLabelClassNames={(arg) =>
                  (arg.resource.extendedProps as { offToday?: boolean }).offToday
                    ? ["resource-off-today"]
                    : []
                }
                resourceLaneClassNames={(arg) =>
                  (arg.resource.extendedProps as { offToday?: boolean }).offToday
                    ? ["resource-off-today"]
                    : []
                }
                dateClick={handleDateClick}
                selectable={isDayView && blockSelectMode}
                // Tapping "Block time" already removed the scroll-vs-select
                // ambiguity FullCalendar's default long-press is there to
                // solve, so don't make a phone/tablet user hold still for a
                // second before the drag starts.
                selectLongPressDelay={0}
                select={handleBlockTimeSelect}
                events={allEvents}
                eventClick={openEditForm}
                editable={true}
                eventDrop={handleEventDrop}
                eventResize={handleEventResize}
                eventContent={renderEventContent}
                eventClassNames={(arg) => {
                  const classes: string[] = [];
                  if (isPastEvent(arg.event.end)) classes.push("fc-event-past");
                  const props = arg.event.extendedProps as {
                    isBlocked?: boolean;
                    status?: AppointmentStatus;
                    checkedOutAt?: string | null;
                  };
                  if (props.isBlocked) classes.push("fc-event-blocked");
                  if (props.status === "cancelled") classes.push("fc-event-cancelled");
                  if (props.status === "no_show") classes.push("fc-event-no-show");
                  if (props.checkedOutAt) classes.push("fc-event-checked-out");
                  return classes;
                }}
                height={viewMode === "day" ? "100%" : "auto"}
                allDaySlot={false}
                slotMinTime="07:00:00"
                slotMaxTime="21:00:00"
                slotDuration={slotDuration}
                slotLabelInterval={slotLabelInterval}
                nowIndicator
                scrollTime={initialScrollTime()}
                scrollTimeReset
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function CalendarPage() {
  return (
    <AuthGuard>
      <CalendarPageInner />
    </AuthGuard>
  );
}
