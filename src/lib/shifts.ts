import { ShiftOverride, WeeklyShift } from "@/lib/supabaseClient";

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

export type EffectiveShift =
  | { working: true; start: string; end: string; source: "override" | "weekly" }
  | { working: false; source: "override" | "weekly" | "none" };

/**
 * Works out whether a staff member is on shift on a given date, and their
 * hours if so. A one-off override (add or off) for that date always wins
 * over the recurring weekly schedule; if more than one override matches the
 * same date (shouldn't normally happen), the most recently created one wins.
 */
export function getEffectiveShift(
  staffId: string,
  date: Date,
  weeklyShifts: WeeklyShift[],
  overrides: ShiftOverride[]
): EffectiveShift {
  const iso = isoDate(date);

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

  const weekly = weeklyShifts.find(
    (w) => w.staff_id === staffId && w.day_of_week === date.getDay()
  );
  if (weekly) {
    return { working: true, start: weekly.start_time, end: weekly.end_time, source: "weekly" };
  }

  return { working: false, source: "none" };
}
