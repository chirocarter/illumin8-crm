// Private calendar feed (iCalendar / .ics) for subscribing from Google Calendar.
//
// Google Calendar's "From URL" subscription can't send a session cookie, so the
// feed authenticates with a secret in the URL instead: an HMAC of the user id
// under SESSION_SECRET. Nothing new to configure, and the link only ever shows
// on that person's own Settings page.
//
// The feed is READ-ONLY and one-way: the CRM stays the source of truth, and
// Google shows a copy. Two feeds per person:
//   • "calendar"  — events, meetings, time off and new-patient appointments
//   • "followups" — open tasks with a due date (all-day), with the business's
//                   phone, contact and last logged note, so a morning brief can
//                   be built from Google Calendar alone.
//
// The pure pieces (token, ICS text) live here so tests don't need a database.
import { createHmac, timingSafeEqual } from "crypto";
import { APP_TIME_ZONE } from "./dates";

const SECRET = process.env.SESSION_SECRET ?? "illumin8-dev-secret-change-me";

export const FEED_KINDS = ["calendar", "followups"] as const;
export type FeedKind = (typeof FEED_KINDS)[number];
/**
 * Every kind of private link signed by this module. "digest" is the CRM digest
 * (crm-digest.ts) — a separate route, but the same signing scheme, and a key
 * minted for one kind never opens another.
 */
export type LinkKind = FeedKind | "digest";

/** Bump to revoke every link at once (everyone re-copies from Settings). */
const TOKEN_VERSION = "v1";

function sig(userId: number, kind: LinkKind, secret: string): string {
  return createHmac("sha256", secret)
    .update(`calendar-feed:${TOKEN_VERSION}:${kind}:${userId}`)
    .digest("base64url")
    .slice(0, 32);
}

/** The URL key for one person's feed: `<userId>-<signature>`. */
export function feedKey(userId: number, kind: LinkKind, secret = SECRET): string {
  return `${userId}-${sig(userId, kind, secret)}`;
}

/** The user id a key belongs to, or null if it is malformed or forged. */
export function verifyFeedKey(key: string, kind: LinkKind, secret = SECRET): number | null {
  const m = /^(\d+)-([A-Za-z0-9_-]{32})(?:\.ics)?$/.exec(key);
  if (!m) return null;
  const userId = Number(m[1]);
  const expected = Buffer.from(sig(userId, kind, secret));
  const given = Buffer.from(m[2]);
  return expected.length === given.length && timingSafeEqual(expected, given) ? userId : null;
}

export function feedPath(userId: number, kind: FeedKind, secret = SECRET): string {
  return `/api/calendar-feed/${kind}/${feedKey(userId, kind, secret)}.ics`;
}

// ---------------------------------------------------------------- ICS text

export type FeedItem = {
  uid: string;          // stable across refreshes, e.g. "event-12"
  title: string;
  start: string;        // local Albuquerque "YYYY-MM-DD" (all-day) or "YYYY-MM-DDTHH:MM[:SS]"
  end?: string | null;  // same shape as start; omitted = 1 hour (timed) / 1 day (all-day)
  location?: string | null;
  description?: string | null;
  url?: string | null;
  status?: "CONFIRMED" | "TENTATIVE" | "CANCELLED";
};

/** RFC 5545 TEXT escaping. */
export function escapeText(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** Fold to 75 octets per line, continuation lines starting with a space. */
export function foldLine(line: string): string {
  const bytes = Buffer.from(line, "utf8");
  if (bytes.length <= 75) return line;
  const parts: string[] = [];
  let current = "";
  let size = 0;
  for (const ch of line) {
    const n = Buffer.byteLength(ch, "utf8");
    const limit = parts.length === 0 ? 75 : 74; // continuation lines lose one to the leading space
    if (size + n > limit) {
      parts.push(current);
      current = "";
      size = 0;
    }
    current += ch;
    size += n;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

const isAllDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
const compactDate = (s: string) => s.slice(0, 10).replace(/-/g, "");
function compactDateTime(s: string): string {
  const [d, t = "00:00"] = s.split("T");
  const [hh = "00", mm = "00", ss = "00"] = t.split(":");
  return `${d.replace(/-/g, "")}T${hh.padStart(2, "0")}${mm.padStart(2, "0")}${ss.slice(0, 2).padStart(2, "0")}`;
}
function addDaysISO(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function plusOneHour(s: string): string {
  const [d, t = "00:00"] = s.split("T");
  const [hh, mm] = t.split(":").map(Number);
  if (hh >= 23) return `${d}T23:59`;
  return `${d}T${String(hh + 1).padStart(2, "0")}:${String(mm || 0).padStart(2, "0")}`;
}

// America/Denver rules (US DST since 2007). Stored times are Albuquerque wall
// clock, so they're emitted with TZID rather than converted to UTC.
const VTIMEZONE = [
  "BEGIN:VTIMEZONE",
  `TZID:${APP_TIME_ZONE}`,
  "BEGIN:DAYLIGHT",
  "TZOFFSETFROM:-0700",
  "TZOFFSETTO:-0600",
  "TZNAME:MDT",
  "DTSTART:19700308T020000",
  "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU",
  "END:DAYLIGHT",
  "BEGIN:STANDARD",
  "TZOFFSETFROM:-0600",
  "TZOFFSETTO:-0700",
  "TZNAME:MST",
  "DTSTART:19701101T020000",
  "RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU",
  "END:STANDARD",
  "END:VTIMEZONE",
];

/**
 * Build an iCalendar document. `stamp` is the generation time in UTC
 * ("YYYYMMDDTHHMMSSZ"), passed in so output is deterministic under test.
 */
export function buildIcs(opts: { name: string; host: string; items: FeedItem[]; stamp: string }): string {
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Illumin8 Outreach//CRM Calendar Feed//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeText(opts.name)}`,
    `X-WR-TIMEZONE:${APP_TIME_ZONE}`,
    // A hint only — Google sets its own refresh pace for subscribed calendars.
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
    "X-PUBLISHED-TTL:PT1H",
    ...VTIMEZONE,
  ];
  for (const it of opts.items) {
    lines.push("BEGIN:VEVENT", `UID:${it.uid}@${opts.host}`, `DTSTAMP:${opts.stamp}`);
    if (isAllDay(it.start)) {
      const end = it.end && isAllDay(it.end) && it.end > it.start ? it.end : addDaysISO(it.start, 1);
      lines.push(`DTSTART;VALUE=DATE:${compactDate(it.start)}`, `DTEND;VALUE=DATE:${compactDate(end)}`);
    } else {
      const end = it.end && !isAllDay(it.end) && it.end > it.start ? it.end : plusOneHour(it.start);
      lines.push(
        `DTSTART;TZID=${APP_TIME_ZONE}:${compactDateTime(it.start)}`,
        `DTEND;TZID=${APP_TIME_ZONE}:${compactDateTime(end)}`,
      );
    }
    lines.push(`SUMMARY:${escapeText(it.title)}`);
    if (it.location) lines.push(`LOCATION:${escapeText(it.location)}`);
    if (it.description) lines.push(`DESCRIPTION:${escapeText(it.description)}`);
    if (it.url) lines.push(`URL:${it.url}`);
    lines.push(`STATUS:${it.status ?? "CONFIRMED"}`, "TRANSP:" + (isAllDay(it.start) ? "TRANSPARENT" : "OPAQUE"), "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(foldLine).join("\r\n") + "\r\n";
}

/** Current UTC instant in ICS form. */
export function icsStamp(d = new Date()): string {
  return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}
