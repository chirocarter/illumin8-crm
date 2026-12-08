// Builds the CRM digest text. See crm-digest.ts for what it's for.
import "server-only";
import { and, eq, gte, inArray, isNotNull } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { humanCountableAccounts } from "./ai-review";
import { addDays, thisWeekRange, todayISO } from "./dates";
import { clip, countWeek, summarizeHistory, type History } from "./crm-digest";

export const DIGEST_PAGE_SIZE = 40;
/** History window. Long enough to see a full never-reached cadence and then some. */
const HISTORY_DAYS = 365;
/** A business touched within this many days stays in the digest without a task. */
const ACTIVE_DAYS = 120;
/** Engaged businesses with no touch for this long are flagged as dormant. */
const DORMANT_DAYS = 60;
const ENGAGED_STATUSES = ["Interested", "Partner Candidate", "Active Partner", "Event Booked", "Event Completed", "Nurture"];
const WEEKLY_GOAL = 100;

const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to.slice(0, 10) + "T12:00:00Z") - Date.parse(from.slice(0, 10) + "T12:00:00Z")) / 86400000);

type Row = {
  account: typeof s.accounts.$inferSelect;
  history: History;
  notes: { at: string; text: string }[];
  task: { due: string; title: string } | null;
  contact: typeof s.contacts.$inferSelect | null;
};

export async function buildDigest(cityId: number | null, origin: string, page: number): Promise<string> {
  const today = todayISO();
  const since = addDays(today, -HISTORY_DAYS);

  const [accounts, tasks, activities] = await Promise.all([
    db.query.accounts.findMany({ where: and(humanCountableAccounts(), cityId == null ? undefined : eq(s.accounts.cityId, cityId)) }),
    db.query.tasks.findMany({
      where: and(eq(s.tasks.status, "Open"), isNotNull(s.tasks.dueDate), isNotNull(s.tasks.accountId),
        cityId == null ? undefined : eq(s.tasks.cityId, cityId)),
    }),
    db.query.activities.findMany({
      where: and(eq(s.activities.systemGenerated, false), gte(s.activities.occurredAt, since),
        isNotNull(s.activities.accountId), cityId == null ? undefined : eq(s.activities.cityId, cityId)),
    }),
  ]);

  // Earliest open task per business — that's the one that's due.
  const taskBy = new Map<number, { due: string; title: string }>();
  for (const t of tasks) {
    const prev = taskBy.get(t.accountId!);
    if (!prev || t.dueDate! < prev.due) taskBy.set(t.accountId!, { due: t.dueDate!.slice(0, 10), title: t.title });
  }
  const actsBy = new Map<number, typeof activities>();
  for (const a of activities) actsBy.set(a.accountId!, [...(actsBy.get(a.accountId!) ?? []), a]);

  const activeCutoff = addDays(today, -ACTIVE_DAYS);
  const selected = accounts.filter((a) => {
    if (taskBy.has(a.id)) return true;
    const acts = actsBy.get(a.id) ?? [];
    return acts.some((x) => x.occurredAt >= activeCutoff) || ENGAGED_STATUSES.includes(a.status);
  });

  // Primary contact: whoever the latest activity was with, else the first on file.
  const contacts = selected.length
    ? await db.query.contacts.findMany({ where: inArray(s.contacts.accountId, selected.map((a) => a.id)) })
    : [];
  const contactById = new Map(contacts.map((c) => [c.id, c]));

  const rows: Row[] = selected.map((account) => {
    const acts = [...(actsBy.get(account.id) ?? [])].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
    const withContact = acts.find((a) => a.contactId != null && contactById.has(a.contactId));
    return {
      account,
      history: summarizeHistory(acts),
      notes: acts.filter((a) => a.notes?.trim()).slice(0, 3).map((a) => ({ at: a.occurredAt.slice(0, 10), text: clip(a.notes) })),
      task: taskBy.get(account.id) ?? null,
      contact: (withContact ? contactById.get(withContact.contactId!) : contacts.find((c) => c.accountId === account.id)) ?? null,
    };
  });

  // Due work first (oldest due date first), then the rest by most recent touch.
  rows.sort((a, b) => {
    if (a.task && b.task) return a.task.due.localeCompare(b.task.due);
    if (a.task) return -1;
    if (b.task) return 1;
    return (b.history.lastTouch?.at ?? "").localeCompare(a.history.lastTouch?.at ?? "");
  });

  const pages = Math.max(1, Math.ceil(rows.length / DIGEST_PAGE_SIZE));
  const p = Math.min(Math.max(1, page), pages);
  const out: string[] = [];
  out.push(`# Illumin8 CRM digest · ${today} · page ${p} of ${pages}`);
  out.push(`Businesses on this list: ${rows.length} (open task, touched in the last ${ACTIVE_DAYS} days, or engaged). ${DIGEST_PAGE_SIZE} per page, due work first.`);
  if (p < pages) out.push(`Next page: ?page=${p + 1}`);

  if (p === 1) {
    const week = thisWeekRange();
    const weekActs = activities.filter((a) => a.occurredAt >= week.from && a.occurredAt < week.to + "T99");
    const w = countWeek(weekActs);
    const overdue = rows.filter((r) => r.task && r.task.due < today).length;
    const dueToday = rows.filter((r) => r.task?.due === today).length;
    out.push("", `## This week (${week.from} Fri – ${week.to} Thu)`);
    out.push(`Touchpoints: ${w.touchpoints} of ${WEEKLY_GOAL} · calls ${w.call} · emails ${w.email} · DMs ${w.dm} · texts ${w.text} · in person ${w.visit}`);
    out.push(`Follow-ups: ${overdue} overdue · ${dueToday} due today`);

    const dormant = rows
      .filter((r) => ENGAGED_STATUSES.includes(r.account.status) && !r.account.doNotContact &&
        (!r.history.lastTouch || daysBetween(r.history.lastTouch.at, today) >= DORMANT_DAYS))
      .sort((a, b) => (a.history.lastTouch?.at ?? "").localeCompare(b.history.lastTouch?.at ?? ""))
      .slice(0, 20);
    if (dormant.length) {
      out.push("", `## Dormant engaged businesses (no touch in ${DORMANT_DAYS}+ days)`);
      for (const r of dormant) {
        const last = r.history.lastTouch ? `${r.history.lastTouch.at.slice(0, 10)} (${daysBetween(r.history.lastTouch.at, today)}d)` : "never";
        out.push(`- ${r.account.name} #${r.account.id} · ${r.account.status} · last touch ${last}`);
      }
    }
  }

  out.push("", "## Businesses");
  for (const r of rows.slice((p - 1) * DIGEST_PAGE_SIZE, p * DIGEST_PAGE_SIZE)) {
    const a = r.account, h = r.history;
    out.push("", `### ${a.name} #${a.id} · ${a.status} · ${a.relationshipStrength} · ${a.vertical}${a.doNotContact ? " · DO NOT CONTACT" : ""}`);
    const reach = [a.phone && `phone ${a.phone}`, a.email && `email ${a.email}`].filter(Boolean).join(" · ");
    if (reach) out.push(reach);
    if (r.contact) {
      const c = r.contact;
      out.push(`contact: ${`${c.firstName} ${c.lastName}`.trim()}${c.title ? ` (${c.title})` : ""}${c.phone ? ` · ${c.phone}` : ""}${c.email ? ` · ${c.email}` : ""}${c.preferredMethod ? ` · prefers ${c.preferredMethod}` : ""}`);
    }
    if (r.task) {
      const late = daysBetween(r.task.due, today);
      out.push(`task: due ${r.task.due}${late > 0 ? ` (overdue ${late}d)` : late === 0 ? " (today)" : ""} · ${clip(r.task.title, 80)}`);
    }
    out.push(h.touches === 0
      ? "history: no touches logged"
      : `history: ${h.touches} touches · ${h.attemptsSinceReach} since last response · last response ${h.lastReachedAt?.slice(0, 10) ?? "never"} · last touch ${h.lastTouch!.at.slice(0, 10)} ${h.lastTouch!.channel}${h.lastTouch!.outcome ? ` (${h.lastTouch!.outcome})` : ""}`);
    const chans = Object.entries(h.byChannel).map(([ch, st]) => `${ch} ${st!.tries}/${st!.reached}`).join(" · ");
    if (chans) out.push(`channels (tries/responses): ${chans}${h.bestChannel ? ` · best: ${h.bestChannel}` : ""}`);
    for (const n of r.notes) out.push(`note ${n.at}: ${n.text}`);
    out.push(`${origin}/accounts/${a.id}`);
  }
  out.push("", "END OF PAGE");
  return out.join("\n") + "\n";
}
