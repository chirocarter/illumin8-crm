// Local-time date helpers. All DB datetimes are local ISO strings, so string
// comparison == chronological comparison.

function pad(n: number) {
  return n < 10 ? `0${n}` : `${n}`;
}

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"];

export function toISODate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function toISODateTime(d: Date): string {
  return `${toISODate(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

// ===================== The business clock =====================
//
// The app runs on Vercel, whose servers keep UTC. Reading "now" straight off
// `new Date()` there puts the day boundary at 5 PM Mountain (6 PM in summer):
// on a Thursday evening the server already believes it is Friday, so the
// Fri–Thu week reads as closed hours early and evening work lands on tomorrow.
//
// Every "today" / "now" in the app goes through localNow(), which reads the
// wall clock in Albuquerque regardless of where the code runs, so days roll
// over at midnight Mountain time, DST included.

/** IANA zone the business runs in. Days and weeks close at midnight here. */
export const APP_TIME_ZONE = "America/Denver";

const wallClock = new Intl.DateTimeFormat("en-US", {
  timeZone: APP_TIME_ZONE,
  year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit",
  hourCycle: "h23",
});

/**
 * The current Albuquerque wall-clock time, as a Date whose local getters
 * (getDate, getDay, getHours…) return Mountain-time values on any machine.
 * Use it for calendar math only — its getTime() is not the true instant, so
 * keep using Date.now() for elapsed-time and expiry checks.
 */
export function localNow(): Date {
  const p: Record<string, number> = {};
  for (const { type, value } of wallClock.formatToParts(new Date())) p[type] = Number(value);
  return new Date(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}

export function todayISO(): string {
  return toISODate(localNow());
}

export function nowISO(): string {
  return toISODateTime(localNow());
}

/**
 * Same moment in SQLite's datetime() format ("YYYY-MM-DD HH:MM:SS"), for the
 * created_at-style columns whose existing rows use that shape. It replaces
 * datetime('now','localtime') — which on Turso is UTC, not Albuquerque.
 */
export function dbNow(): string {
  return nowISO().replace("T", " ");
}

/**
 * Milliseconds since a stored local timestamp. Stored times are Albuquerque
 * wall-clock strings, so they're compared with localNow() rather than
 * Date.now() (the true instant), which would be off by the UTC offset.
 */
export function msSince(stamp: string): number {
  const t = Date.parse(stamp.replace(" ", "T"));
  return Number.isFinite(t) ? localNow().getTime() - t : Infinity;
}

// ===================== The reporting week =====================
//
// Weeks run FRIDAY → THURSDAY.
//
// Leadership pulls the weekly performance report on Friday morning covering
// the period that closed at midnight Thursday (Mountain time — see localNow), so the week is anchored on Friday
// rather than Monday. From inside a Mon–Sun head this reads as "last Friday
// through this Thursday": on Mon Aug 10 the week is Fri Aug 7 – Thu Aug 13.
//
// Every "week" in the app — Command Center, calendar, spend, goals, all
// reports — resolves through the helpers below, so the definition is stated
// once here. Changing WEEK_START_DOW moves the whole app together.

/** Day the week opens on: 0 = Sun, 1 = Mon … 5 = Fri. */
export const WEEK_START_DOW = 5;

/** Position of `d` within the reporting week: 0 = Friday … 6 = Thursday. */
export function weekdayIndex(d: Date): number {
  return (d.getDay() - WEEK_START_DOW + 7) % 7;
}

/** Short day labels in reporting-week order. */
export const WEEK_DAY_LABELS = ["Fri", "Sat", "Sun", "Mon", "Tue", "Wed", "Thu"] as const;

/** Friday opening the week containing `d`. */
export function startOfWeek(d: Date = localNow()): Date {
  const out = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  out.setDate(out.getDate() - weekdayIndex(out));
  return out;
}

export function endOfWeek(d: Date = localNow()): Date {
  const s = startOfWeek(d);
  s.setDate(s.getDate() + 6); // Thursday — ranges are inclusive on both ends
  return s;
}

/** [inclusive from, inclusive to] ISO dates for the Fri–Thu week containing today. */
export function thisWeekRange(): { from: string; to: string } {
  return { from: toISODate(startOfWeek()), to: toISODate(endOfWeek()) };
}

/**
 * The week before the one containing today — which is always the most recently
 * COMPLETED week, on any day. On Thu Aug 13 (the current week's last day) it is
 * Jul 31 – Aug 6; on Fri Aug 14 it becomes Aug 7 – Aug 13, the period the
 * Friday report covers.
 */
export function lastWeekRange(): { from: string; to: string } {
  const d = localNow();
  d.setDate(d.getDate() - 7);
  return weekRangeOf(d);
}

/** Fri–Thu (inclusive) week containing `d`. */
export function weekRangeOf(d: Date): { from: string; to: string } {
  return { from: toISODate(startOfWeek(d)), to: toISODate(endOfWeek(d)) };
}

/** Full calendar month (inclusive both ends) containing `d`. */
export function monthRangeOf(d: Date): { from: string; to: string } {
  const first = new Date(d.getFullYear(), d.getMonth(), 1);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0); // day 0 of next month
  return { from: toISODate(first), to: toISODate(last) };
}

/** Long month label, e.g. "July 2026". */
export function fmtMonth(iso: string): string {
  const d = new Date(iso.slice(0, 10) + "T00:00:00");
  return `${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`;
}

export function addDays(iso: string, days: number): string {
  const [y, m, day] = iso.slice(0, 10).split("-").map(Number);
  const d = new Date(y, m - 1, day);
  d.setDate(d.getDate() + days);
  return toISODate(d);
}

export function daysBetween(fromISO: string, toISO: string): number {
  const a = new Date(fromISO.slice(0, 10) + "T00:00:00");
  const b = new Date(toISO.slice(0, 10) + "T00:00:00");
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "Tue, Jul 7" — short human-friendly date. */
export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso.length <= 10 ? iso + "T00:00:00" : iso);
  if (isNaN(d.getTime())) return "—";
  return `${DAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}`;
}

/** "Jul 7, 2026" */
export function fmtDateLong(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso.length <= 10 ? iso + "T00:00:00" : iso);
  if (isNaN(d.getTime())) return "—";
  return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
}

/** "Jul 7, 11:30 AM" */
export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "—";
  let h = d.getHours();
  const ampm = h >= 12 ? "PM" : "AM";
  h = h % 12 || 12;
  const mins = d.getMinutes();
  const time = mins === 0 ? `${h} ${ampm}` : `${h}:${pad(mins)} ${ampm}`;
  return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${time}`;
}

/** Resolve a report date range from searchParams, defaulting to this week. */
export function rangeFromSP(sp: Record<string, string | string[] | undefined>): { from: string; to: string } {
  const get = (k: string) => {
    const v = sp[k];
    const str = Array.isArray(v) ? v[0] : v;
    return str && str.length ? str : undefined;
  };
  const def = thisWeekRange();
  return { from: get("from") ?? def.from, to: get("to") ?? def.to };
}

export function fmtMoney(n: number | null | undefined): string {
  if (!n) return "$0";
  return "$" + Math.round(n).toLocaleString("en-US");
}

// ===================== Booked hours =====================

const STAMP = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/;

/** Wall-clock minutes since the epoch for a stored "YYYY-MM-DDTHH:MM[:SS]", or null without a time. */
function wallMinutes(iso: string): number | null {
  const m = iso.match(STAMP);
  if (!m) return null;
  const [, y, mo, d, h, mi] = m.map(Number);
  return Date.UTC(y, mo - 1, d, h, mi) / 60000;
}

/**
 * How long a meeting or event is booked for, in minutes: end minus start.
 *
 * Null when there is no real block to measure — no start, no end (only a start
 * time was picked), a date with no time, or an end that isn't after the start.
 * Null items show no hours and are left out of hours totals; they never count
 * as zero. Measured on the wall clock, so an evening event reads the same
 * length on any server.
 */
export function bookedMinutes(startsAt: string | null | undefined, endsAt: string | null | undefined): number | null {
  if (!startsAt || !endsAt) return null;
  const a = wallMinutes(startsAt), b = wallMinutes(endsAt);
  if (a === null || b === null || b <= a) return null;
  return b - a;
}

/** "1h 30m", "2h", "45m"; "—" for no hours. */
export function fmtHours(minutes: number | null | undefined): string {
  if (minutes == null) return "—";
  const h = Math.floor(minutes / 60), m = Math.round(minutes % 60);
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}
