// UK bank holidays, computed algorithmically rather than from a hardcoded
// list, so any past or future year works correctly with no yearly upkeep.
//
// Scoped to England & Wales — the usual default when a region isn't
// specified. Scotland (2 January instead of Easter Monday, St Andrew's Day)
// and Northern Ireland (St Patrick's Day, Battle of the Boyne) each have
// their own extra or different dates, which aren't included here.
//
// A handful of one-off historical substitutions aren't modelled either: the
// 2002, 2012 and 2022 Spring bank holiday moves for the Golden/Diamond/
// Platinum Jubilees, and the 2020 VE Day 75th anniversary Early May move.
// These are rare, backward-looking exceptions that won't affect forward-
// looking scheduling — if a similar one-off is ever announced, it can be
// special-cased here.

export type BankHoliday = { date: string; name: string };

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function toIso(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function ymd(year: number, monthIndex0: number, day: number): string {
  return `${year}-${pad(monthIndex0 + 1)}-${pad(day)}`;
}

function addDaysDate(date: Date, days: number): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

/** Easter Sunday for a given year (Meeus/Jones/Butcher Gregorian algorithm). */
function easterSunday(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const monthIndex0 = Math.floor((h + l - 7 * m + 114) / 31) - 1; // 2=March, 3=April
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, monthIndex0, day);
}

function firstMonday(year: number, monthIndex0: number): Date {
  const first = new Date(year, monthIndex0, 1);
  const offset = (1 - first.getDay() + 7) % 7;
  return addDaysDate(first, offset);
}

function lastMonday(year: number, monthIndex0: number): Date {
  const lastDay = new Date(year, monthIndex0 + 1, 0);
  const offset = (lastDay.getDay() - 1 + 7) % 7;
  return addDaysDate(lastDay, -offset);
}

const cache = new Map<number, BankHoliday[]>();

/** Every England & Wales bank holiday falling in `year`, in date order. */
export function getUkBankHolidays(year: number): BankHoliday[] {
  const cached = cache.get(year);
  if (cached) return cached;

  const holidays: BankHoliday[] = [];

  // New Year's Day — moved to the following Monday when it falls on a
  // weekend.
  const jan1Dow = new Date(year, 0, 1).getDay();
  const newYearsDay = jan1Dow === 6 ? 3 : jan1Dow === 0 ? 2 : 1;
  holidays.push({ date: ymd(year, 0, newYearsDay), name: "New Year's Day" });

  const easter = easterSunday(year);
  holidays.push({ date: toIso(addDaysDate(easter, -2)), name: "Good Friday" });
  holidays.push({ date: toIso(addDaysDate(easter, 1)), name: "Easter Monday" });

  holidays.push({ date: toIso(firstMonday(year, 4)), name: "Early May bank holiday" });
  holidays.push({ date: toIso(lastMonday(year, 4)), name: "Spring bank holiday" });
  holidays.push({ date: toIso(lastMonday(year, 7)), name: "Summer bank holiday" });

  // Christmas Day and Boxing Day — each moved to the next available weekday
  // when it falls on a weekend, per the published substitute-day rule.
  const dec25Dow = new Date(year, 11, 25).getDay();
  let christmasDay = 25;
  let boxingDay = 26;
  if (dec25Dow === 5) {
    boxingDay = 28; // Fri 25th (fine), Sat 26th -> Mon 28th
  } else if (dec25Dow === 6) {
    christmasDay = 27; // Sat 25th -> Mon 27th
    boxingDay = 28; // Sun 26th -> Tue 28th
  } else if (dec25Dow === 0) {
    christmasDay = 27; // Sun 25th -> Tue 27th (Mon 26th is already Boxing Day)
  }
  holidays.push({ date: ymd(year, 11, christmasDay), name: "Christmas Day" });
  holidays.push({ date: ymd(year, 11, boxingDay), name: "Boxing Day" });

  holidays.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  cache.set(year, holidays);
  return holidays;
}

/** The bank holiday falling on `date`, if any. */
export function getUkBankHoliday(date: Date): BankHoliday | null {
  const iso = toIso(date);
  return getUkBankHolidays(date.getFullYear()).find((h) => h.date === iso) ?? null;
}
