// The itemised lists behind the Performance Report's "Items Booked" and
// "Items Attended" sections: one row per event (no meetings), so the PDF shows
// WHICH ones moved this period rather than only how many.
//
// Same date rules as the counts in metrics.ts, so a list and its headline
// number never disagree:
//   - Booked   = bookedAt (stamped the first time the item reached
//                Booked/Confirmed) falls in range — like Events/Meetings Booked.
//   - Attended = status Completed / Follow-Up Needed and startsAt falls in
//                range — like Events Held / Meetings Attended.
//
// Hours = how long each item is booked for (end minus start). An item with
// only a start time shows no hours and is left out of the hours total.
//
// Events only: meetings, internal meetings and time off are left out of both
// lists (the same types Events Booked / Held leave out).
import { db, schema as s } from "@/db";
import { and, count, eq, gte, inArray, lt, notInArray, type SQL } from "drizzle-orm";
import { scopeConds } from "./scope";
import { NON_OUTREACH_EVENT_TYPES } from "./taxonomy";
import type { MetricScope } from "./metrics";
import { bookedMinutes } from "./dates";

/** Event types that never appear on the itemised lists: meetings and calendar blocks. */
export const NOT_LISTED_EVENT_TYPES = NON_OUTREACH_EVENT_TYPES;

/** Statuses that mean the meeting or event actually happened. */
export const ATTENDED_STATUSES = ["Completed", "Follow-Up Needed"] as const;

export type WeekItem = {
  id: number;
  name: string;
  type: string;
  status: string;
  startsAt: string | null;
  endsAt: string | null;
  bookedAt: string | null;
  /** Booked length (end minus start) in minutes; null when there's no end time. */
  bookedMinutes: number | null;
  business: string | null;
  expectedAttendees: number;
  actualAttendees: number;
  /** Appointments attributed to this event (appointments.eventId), all time. */
  patientsBooked: number;
};

function upper(to: string) {
  return to + "T99"; // after any time on `to`, matching metrics.ts
}

async function itemsWhere(where: SQL, orderBy: "startsAt" | "bookedAt"): Promise<WeekItem[]> {
  const rows = await db
    .select({
      id: s.events.id,
      name: s.events.name,
      type: s.events.type,
      status: s.events.status,
      startsAt: s.events.startsAt,
      endsAt: s.events.endsAt,
      bookedAt: s.events.bookedAt,
      business: s.accounts.name,
      expectedAttendees: s.events.expectedAttendees,
      actualAttendees: s.events.actualAttendees,
    })
    .from(s.events)
    .leftJoin(s.accounts, eq(s.events.accountId, s.accounts.id))
    .where(where)
    .orderBy(orderBy === "startsAt" ? s.events.startsAt : s.events.bookedAt, s.events.id);

  // Patients booked uses the attribution the CRM already keeps: an appointment
  // linked to the event. Counted all-time, because a patient booked the week
  // after an event still came from it — the event page counts it the same way.
  const ids = rows.map((r) => r.id);
  const counts = ids.length
    ? await db.select({ eventId: s.appointments.eventId, n: count() })
        .from(s.appointments)
        .where(inArray(s.appointments.eventId, ids))
        .groupBy(s.appointments.eventId)
    : [];
  const byEvent = new Map(counts.map((c) => [c.eventId, Number(c.n)]));

  return rows.map((r) => ({
    ...r,
    bookedMinutes: bookedMinutes(r.startsAt, r.endsAt),
    patientsBooked: byEvent.get(r.id) ?? 0,
  }));
}

/** Events booked during [from, to] (date-only, inclusive). */
export function itemsBooked(from: string, to: string, scope: MetricScope = {}) {
  return itemsWhere(and(
    gte(s.events.bookedAt, from), lt(s.events.bookedAt, upper(to)),
    notInArray(s.events.type, [...NOT_LISTED_EVENT_TYPES]),
    ...scopeConds(s.events, scope),
  )!, "bookedAt");
}

/** Events that took place during [from, to] and were completed. */
export function itemsAttended(from: string, to: string, scope: MetricScope = {}) {
  return itemsWhere(and(
    inArray(s.events.status, [...ATTENDED_STATUSES]),
    gte(s.events.startsAt, from), lt(s.events.startsAt, upper(to)),
    notInArray(s.events.type, [...NOT_LISTED_EVENT_TYPES]),
    ...scopeConds(s.events, scope),
  )!, "startsAt");
}
