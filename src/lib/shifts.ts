import { ShiftOverride, Staff, WeeklyShift } from "@/lib/supabaseClient";
import { getUkBankHoliday } from "@/lib/bankHolidays";

export const DAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

export const DAY_NAMES_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** YYYY-MM-DD in local time (not UTC — avoids off-by-one-day issues). */
export function isoDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The Sunday that starts the week containing `date` (local time, midnight). */
export function startOfWeek(date: Date): Date {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() - d.getDay());
  return d;
}

export function addDays(date: Date, days: number): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

/** "09:00:00" -> "9:00 AM" */
export function formatTimeLabel(time: string): string {
  const [hStr, mStr] = time.split(":");
  const h = Number(hStr);
  const m = Number(mStr);
  const period = h < 12 ? "AM" : "PM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${period}`;
}

/**
 * A Date's local time of day as "9:00 AM" — the same 12-hour style as
 * formatTimeLabel above and the calendar grid, used everywhere a
 * timestamp's time needs showing so nothing reverts to 24-hour time.
 */
export function formatTimeOfDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return formatTimeLabel(`${pad(date.getHours())}:${pad(date.getMinutes())}`);
}

export type EffectiveShift =
  | { working: true; start: string; end: string; source: "override" | "weekly" }
  | { working: false; source: "override" | "weekly" | "none" | "holiday"; holidayName?: string };

export const CYCLE_LENGTHS = [1, 2, 3, 4];

/** Full weeks between two Sunday-aligned dates (can be negative). */
function weeksBetween(aSunday: Date, bSunday: Date): number {
  const msPerWeek = 7 * 24 * 60 * 60 * 1000;
  return Math.round((bSunday.getTime() - aSunday.getTime()) / msPerWeek);
}

/**
 * Which week of a rotation `date` falls in — always 0 for a plain weekly
 * schedule (cycleWeeks <= 1). Weeks are counted from the Sunday of
 * `anchorDate` (the week an admin marks as "week 1"), wrapping every
 * `cycleWeeks` weeks, and can run backwards for a date before the anchor.
 */
export function cycleWeekForDate(date: Date, cycleWeeks: number, anchorDate: string): number {
  if (cycleWeeks <= 1) return 0;
  const anchorSunday = startOfWeek(new Date(anchorDate + "T00:00:00"));
  const thisSunday = startOfWeek(date);
  const diff = weeksBetween(anchorSunday, thisSunday);
  return ((diff % cycleWeeks) + cycleWeeks) % cycleWeeks;
}

/**
 * Works out whether a staff member is on shift on a given date, and their
 * hours if so. A one-off override (add or off) for that date always wins
 * over everything else; if more than one override matches the same date
 * (shouldn't normally happen), the most recently created one wins. Next, a
 * UK bank holiday (see bankHolidays.ts) counts as everyone being off by
 * default — an explicit "add" override still lets an admin roster someone
 * on for a holiday that's open. Failing both of those, the recurring weekly
 * schedule applies, which can itself rotate over 1–4 weeks
 * (staff.shift_cycle_weeks), counted from staff.shift_cycle_anchor.
 */
export function getEffectiveShift(
  staffMember: Pick<Staff, "id" | "shift_cycle_weeks" | "shift_cycle_anchor">,
  date: Date,
  weeklyShifts: WeeklyShift[],
  overrides: ShiftOverride[]
): EffectiveShift {
  const iso = isoDate(date);
  const staffId = staffMember.id;

  const matchingOverrides = overrides
    .filter((o) => o.staff_id === staffId && o.start_date <= iso && o.end_date >= iso)
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1));

  if (matchingOverrides.length > 0) {
    const o = matchingOverrides[0];
    if (o.type === "off") {
      return { working: false, source: "override" };
    }
    return { working: true, start: o.start_time!, end: o.end_time!, source: "override" };
  }

  const holiday = getUkBankHoliday(date);
  if (holiday) {
    return { working: false, source: "holiday", holidayName: holiday.name };
  }

  const cycleWeek = cycleWeekForDate(
    date,
    staffMember.shift_cycle_weeks ?? 1,
    staffMember.shift_cycle_anchor ?? isoDate(startOfWeek(date))
  );

  const weekly = weeklyShifts.find(
    (w) => w.staff_id === staffId && w.cycle_week === cycleWeek && w.day_of_week === date.getDay()
  );
  if (weekly) {
    return { working: true, start: weekly.start_time, end: weekly.end_time, source: "weekly" };
  }

  return { working: false, source: "none" };
}

/**
 * Whether the RECURRING weekly schedule alone (ignoring any one-off
 * override) has this staff member working on `date`. Used to tell "not
 * normally scheduled today" apart from "normally scheduled, but a one-off
 * override is excluding them today" — the calendar keeps the latter visible
 * (greyed out) rather than hiding them, since they're still regularly on
 * shift, just not this particular day.
 */
export function isWeeklyScheduledWorking(
  staffMember: Pick<Staff, "id" | "shift_cycle_weeks" | "shift_cycle_anchor">,
  date: Date,
  weeklyShifts: WeeklyShift[]
): boolean {
  const cycleWeek = cycleWeekForDate(
    date,
    staffMember.shift_cycle_weeks ?? 1,
    staffMember.shift_cycle_anchor ?? isoDate(startOfWeek(date))
  );
  return weeklyShifts.some(
    (w) => w.staff_id === staffMember.id && w.cycle_week === cycleWeek && w.day_of_week === date.getDay()
  );
}
