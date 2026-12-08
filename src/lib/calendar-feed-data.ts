// Reads the records behind the private calendar feeds. See calendar-feed.ts.
import "server-only";
import { and, desc, eq, gte, inArray, isNotNull, lt, type SQL } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import { db, schema as s } from "@/db";
import { humanCountableEvents } from "./ai-review";
import { addDays, todayISO } from "./dates";
import { MEETING_EVENT_TYPES, OPEN_STAGES } from "./taxonomy";
import type { FeedItem } from "./calendar-feed";

// Window kept modest so Google's fetch stays fast. Overdue follow-ups reach
// further back than events because they still need doing.
const EVENT_LOOKBACK_DAYS = 30;
const TASK_LOOKBACK_DAYS = 60;
const LOOKAHEAD_DAYS = 365;

const TENTATIVE_STATUSES = ["Idea", "Planning", "Date Pending"];
const HIDDEN_EVENT_STATUSES = ["Canceled", "Lost"];
// Same rule as the Opportunities list's "stale" filter (lists.ts).
const STALE_DEAL_DAYS = 14;
const STALE_LIST_MAX = 25;

const joinLines = (parts: (string | null | undefined | false)[]) =>
  parts.filter((p): p is string => typeof p === "string" && p.trim() !== "").join("\n");

function cityFilter(col: SQLiteColumn, cityId: number | null): SQL | undefined {
  return cityId == null ? undefined : eq(col, cityId);
}

/** Events, meetings, time off and new-patient appointments for one person's city. */
export async function calendarItems(cityId: number | null, origin: string): Promise<FeedItem[]> {
  const today = todayISO();
  const from = addDays(today, -EVENT_LOOKBACK_DAYS);
  const to = addDays(today, LOOKAHEAD_DAYS) + "T99";

  const [events, appointments] = await Promise.all([
    db.query.events.findMany({
      where: and(
        humanCountableEvents(), cityFilter(s.events.cityId, cityId),
        isNotNull(s.events.startsAt), gte(s.events.startsAt, from), lt(s.events.startsAt, to),
      ),
    }),
    db.query.appointments.findMany({
      where: and(
        cityFilter(s.appointments.cityId, cityId),
        isNotNull(s.appointments.scheduledAt), gte(s.appointments.scheduledAt, from), lt(s.appointments.scheduledAt, to),
      ),
    }),
  ]);

  const accountIds = [...new Set(events.map((e) => e.accountId).filter((id): id is number => id != null))];
  const accounts = accountIds.length
    ? await db.query.accounts.findMany({ where: inArray(s.accounts.id, accountIds) })
    : [];
  const accountName = new Map(accounts.map((a) => [a.id, a.name]));

  const items: FeedItem[] = [];
  for (const e of events) {
    if (HIDDEN_EVENT_STATUSES.includes(e.status)) continue;
    const isMeeting = (MEETING_EVENT_TYPES as readonly string[]).includes(e.type);
    items.push({
      uid: `event-${e.id}`,
      title: isMeeting ? e.name : `${e.name} (${e.type})`,
      start: e.startsAt!,
      end: e.endsAt,
      location: e.locationText,
      status: TENTATIVE_STATUSES.includes(e.status) ? "TENTATIVE" : "CONFIRMED",
      url: `${origin}/events/${e.id}`,
      description: joinLines([
        `Status: ${e.status}`,
        e.accountId != null && accountName.get(e.accountId) ? `Business: ${accountName.get(e.accountId)}` : null,
        e.expectedAttendees ? `Expected attendance: ${e.expectedAttendees}` : null,
        e.notes,
        `CRM: ${origin}/events/${e.id}`,
      ]),
    });
  }
  for (const a of appointments) {
    if (a.status === "Canceled") continue;
    items.push({
      uid: `appointment-${a.id}`,
      title: `Appt: ${a.personName || "Unnamed"}`,
      start: a.scheduledAt!,
      url: `${origin}/appointments/${a.id}/edit`,
      description: joinLines([`Status: ${a.status}`, a.offer ? `Offer: ${a.offer}` : null, a.notes]),
    });
  }
  return items;
}

/**
 * Open follow-up tasks as all-day items, each carrying what's needed to make
 * the call: business phone, contact, and the last activity logged with them.
 */
export async function followUpItems(cityId: number | null, origin: string): Promise<FeedItem[]> {
  const today = todayISO();
  const from = addDays(today, -TASK_LOOKBACK_DAYS);
  const to = addDays(today, LOOKAHEAD_DAYS) + "T99";

  const [tasks, staleDeals] = await Promise.all([
    db.query.tasks.findMany({
      where: and(
        eq(s.tasks.status, "Open"), cityFilter(s.tasks.cityId, cityId),
        isNotNull(s.tasks.dueDate), gte(s.tasks.dueDate, from), lt(s.tasks.dueDate, to),
      ),
    }),
    db.query.opportunities.findMany({
      where: and(
        cityFilter(s.opportunities.cityId, cityId),
        inArray(s.opportunities.stage, [...OPEN_STAGES]),
        lt(s.opportunities.stageChangedAt, addDays(today, -STALE_DEAL_DAYS)),
      ),
      orderBy: [s.opportunities.stageChangedAt],
    }),
  ]);

  const ids = (pick: (t: (typeof tasks)[number]) => number | null) =>
    [...new Set(tasks.map(pick).filter((id): id is number => id != null))];
  const accountIds = [...new Set([
    ...ids((t) => t.accountId),
    ...staleDeals.map((o) => o.accountId).filter((id): id is number => id != null),
  ])];
  const contactIds = ids((t) => t.contactId);
  const leadIds = ids((t) => t.leadId);

  const [accounts, contacts, leads, recent] = await Promise.all([
    accountIds.length ? db.query.accounts.findMany({ where: inArray(s.accounts.id, accountIds) }) : [],
    contactIds.length ? db.query.contacts.findMany({ where: inArray(s.contacts.id, contactIds) }) : [],
    leadIds.length ? db.query.leads.findMany({ where: inArray(s.leads.id, leadIds) }) : [],
    accountIds.length
      ? db.query.activities.findMany({
          where: and(inArray(s.activities.accountId, accountIds), eq(s.activities.systemGenerated, false)),
          orderBy: [desc(s.activities.occurredAt)],
        })
      : [],
  ]);
  const accountById = new Map(accounts.map((a) => [a.id, a]));
  const contactById = new Map(contacts.map((c) => [c.id, c]));
  const leadById = new Map(leads.map((l) => [l.id, l]));
  const lastActivity = new Map<number, (typeof recent)[number]>();
  for (const act of recent) if (act.accountId != null && !lastActivity.has(act.accountId)) lastActivity.set(act.accountId, act);

  const items = tasks.map((t): FeedItem => {
    const account = t.accountId != null ? accountById.get(t.accountId) : undefined;
    const contact = t.contactId != null ? contactById.get(t.contactId) : undefined;
    const lead = t.leadId != null ? leadById.get(t.leadId) : undefined;
    const last = account ? lastActivity.get(account.id) : undefined;
    const person = contact ?? lead;
    const personName = person ? `${person.firstName} ${person.lastName}`.trim() : null;
    return {
      uid: `task-${t.id}`,
      title: account && !t.title.includes(account.name) ? `${t.title} · ${account.name}` : t.title,
      start: t.dueDate!.slice(0, 10),
      url: `${origin}/tasks/${t.id}`,
      description: joinLines([
        account ? `Business: ${account.name}${account.phone ? ` · ${account.phone}` : ""}` : null,
        account ? `Status: ${account.status} · ${account.relationshipStrength}` : null,
        personName
          ? `Contact: ${personName}${contact?.title ? ` (${contact.title})` : ""}${person?.phone ? ` · ${person.phone}` : ""}${person?.email ? ` · ${person.email}` : ""}`
          : null,
        contact?.preferredMethod ? `Prefers: ${contact.preferredMethod}` : null,
        t.notes ? `Task notes: ${t.notes}` : null,
        last
          ? `Last activity ${last.occurredAt.slice(0, 10)}: ${last.type}${last.outcome ? ` · ${last.outcome}` : ""}${last.notes ? ` · ${last.notes}` : ""}`
          : null,
        `CRM: ${origin}/tasks/${t.id}`,
      ]),
    };
  });

  // One all-day item on today listing deals that have gone quiet, so the
  // morning brief can flag them without opening the CRM.
  if (staleDeals.length > 0) {
    const daysSince = (stamp: string) =>
      Math.round((Date.parse(today + "T12:00:00Z") - Date.parse(stamp.slice(0, 10) + "T12:00:00Z")) / 86400000);
    const lines = staleDeals.slice(0, STALE_LIST_MAX).map((o) => {
      const account = o.accountId != null ? accountById.get(o.accountId) : undefined;
      const last = account ? lastActivity.get(account.id) : undefined;
      return joinLines([
        `• ${o.name}${account ? ` · ${account.name}${account.phone ? ` · ${account.phone}` : ""}` : ""}`,
        `  ${o.stage}, unchanged ${daysSince(o.stageChangedAt)} days${o.nextStep ? ` · next: ${o.nextStep}` : ""}`,
        last ? `  last: ${last.occurredAt.slice(0, 10)} ${last.type}${last.outcome ? ` · ${last.outcome}` : ""}` : "  no activity logged",
        `  ${origin}/opportunities/${o.id}`,
      ]);
    });
    items.push({
      uid: `stale-deals-${today}`,
      title: `CRM flags: ${staleDeals.length} stale deal${staleDeals.length === 1 ? "" : "s"}`,
      start: today,
      description: joinLines([
        `Open deals whose stage hasn't moved in ${STALE_DEAL_DAYS}+ days, oldest first.`,
        ...lines,
        staleDeals.length > STALE_LIST_MAX ? `…and ${staleDeals.length - STALE_LIST_MAX} more: ${origin}/opportunities?stale=1` : null,
      ]),
    });
  }
  return items;
}
