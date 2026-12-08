// CRM digest: reading Carter's logging convention back out (E:/IM: prefixes on
// "Left Voicemail" phone calls), attempt streaks, best channel, the weekly
// count, and the private link's isolation (city, agent, forged keys).
import { before, test } from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { NextRequest } from "next/server";
import * as schema from "../src/db/schema";

delete process.env.TURSO_DATABASE_URL;
delete process.env.TURSO_AUTH_TOKEN;

const sqlite = new Database(":memory:");
sqlite.pragma("foreign_keys = ON");
const testDb = drizzle(sqlite, { schema });
migrate(testDb, { migrationsFolder: "drizzle" });
(globalThis as { __db?: unknown }).__db = testDb;

const load = async () => ({
  dbModule: await import("@/db"),
  digest: await import("@/lib/crm-digest"),
  feed: await import("@/lib/calendar-feed"),
  GET: (await import("@/app/api/crm-digest/[key]/route")).GET,
  dates: await import("@/lib/dates"),
});
let m: Awaited<ReturnType<typeof load>>;

const run = (sql: string, ...args: unknown[]) => sqlite.prepare(sql).run(...args);
const ABQ = 1, MCK = 2, CARTER = 1, AGENT = 2;
let today = "";

async function fetchDigest(key: string, page?: number) {
  const q = page ? `?page=${page}` : "";
  const req = new NextRequest(`https://crm.test/api/crm-digest/${key}${q}`);
  const res = await m.GET(req, { params: Promise.resolve({ key }) });
  return { status: res.status, body: await res.text() };
}

before(async () => {
  m = await load();
  assert.equal(m.dbModule.db, testDb);
  today = m.dates.todayISO();
  const at = (days: number) => `${m.dates.addDays(today, days)}T10:00:00`;

  run("insert into cities (id, name) values (?, 'McKinney')", MCK); // Albuquerque (1) comes from migration 0007
  run("insert into users (id, email, name, password_hash, role, city_id) values (?, 'c@x.test', 'Carter', 'x', 'admin', ?)", CARTER, ABQ);
  run("insert into users (id, email, name, password_hash, role, city_id) values (?, 'a@x.test', 'Agent', 'x', 'agent', ?)", AGENT, ABQ);
  run("insert into accounts (id, name, phone, status, city_id) values (1, 'Rodey Law Firm', '505-555-0101', 'Contacted', ?)", ABQ);
  run("insert into accounts (id, name, status, city_id) values (2, 'Quiet Partner Gym', 'Active Partner', ?)", ABQ);
  run("insert into accounts (id, name, status, city_id) values (3, 'Texas Gym', 'Contacted', ?)", MCK);
  run("insert into accounts (id, name, status, city_id) values (4, 'Cold Untouched', 'New Prospect', ?)", ABQ);
  run("insert into contacts (id, first_name, last_name, title, account_id, phone, preferred_method) values (1, 'Dana', 'Reyes', 'HR Director', 1, '505-555-0199', 'Email')");

  // Rodey: reached by email in Nov, then 3 unanswered tries (call, E:, IM:)
  run("insert into activities (type, outcome, account_id, contact_id, occurred_at, notes, city_id) values ('Phone Call', 'Left Voicemail', 1, 1, ?, 'E: sent recap', ?)", at(-40), ABQ);
  run("insert into activities (type, outcome, account_id, contact_id, occurred_at, notes, city_id) values ('Email', 'Good Conversation', 1, 1, ?, 'replied, call after holidays', ?)", at(-30), ABQ);
  run("insert into activities (type, outcome, account_id, occurred_at, notes, city_id) values ('Phone Call', 'No Answer', 1, ?, null, ?)", at(-3), ABQ);
  run("insert into activities (type, outcome, account_id, occurred_at, notes, city_id) values ('Phone Call', 'Left Voicemail', 1, ?, 'E: holiday event invite', ?)", at(-2), ABQ);
  run("insert into activities (type, outcome, account_id, occurred_at, notes, city_id) values ('Phone Call', 'Left Voicemail', 1, ?, 'IM: congrats on the award', ?)", at(-1), ABQ);
  run("insert into activities (type, outcome, account_id, occurred_at, notes, system_generated, city_id) values ('Note', null, 1, ?, 'system flip', 1, ?)", at(-1), ABQ);
  // Quiet partner: last touch 90 days ago -> dormant
  run("insert into activities (type, outcome, account_id, occurred_at, city_id) values ('Meeting', 'Good Conversation', 2, ?, ?)", at(-90), ABQ);
  run("insert into activities (type, outcome, account_id, occurred_at, city_id) values ('Phone Call', 'Interested', 3, ?, ?)", at(-1), MCK);
  run("insert into tasks (title, due_date, status, account_id, city_id) values ('Follow up', ?, 'Open', 1, ?)", m.dates.addDays(today, -2), ABQ);
});

test("classifyActivity reads the E:/IM: convention back out", () => {
  const c = m.digest.classifyActivity;
  assert.deepEqual(c({ type: "Phone Call", outcome: "Left Voicemail", notes: "E: sent recap" }), { channel: "email", reached: false, gatekeeper: false });
  assert.deepEqual(c({ type: "Phone Call", outcome: "Left Voicemail", notes: "IM: congrats" }), { channel: "dm", reached: false, gatekeeper: false });
  assert.deepEqual(c({ type: "Phone Call", outcome: "Interested", notes: "E: they wrote back" }), { channel: "email", reached: true, gatekeeper: false });
  assert.deepEqual(c({ type: "Phone Call", outcome: "Spoke with Gatekeeper", notes: null }), { channel: "call", reached: false, gatekeeper: true });
  assert.equal(c({ type: "Lunch and Learn", outcome: null, notes: null }).reached, true);
  assert.equal(c({ type: "Note", outcome: null, notes: "x" }).reached, null);
});

test("summarizeHistory counts the unanswered streak and picks the channel that answers", () => {
  const h = m.digest.summarizeHistory([
    { occurredAt: "2026-11-01T10:00", type: "Phone Call", outcome: "No Answer", notes: null },
    { occurredAt: "2026-11-05T10:00", type: "Phone Call", outcome: "Good Conversation", notes: "E: replied" },
    { occurredAt: "2026-11-10T10:00", type: "Phone Call", outcome: "No Answer", notes: null },
    { occurredAt: "2026-11-12T10:00", type: "Phone Call", outcome: "Left Voicemail", notes: "IM: hi" },
  ]);
  assert.equal(h.touches, 4);
  assert.equal(h.attemptsSinceReach, 2);
  assert.equal(h.lastReachedAt, "2026-11-05T10:00");
  assert.deepEqual(h.lastTouch, { at: "2026-11-12T10:00", channel: "dm", outcome: "Left Voicemail" });
  assert.equal(h.bestChannel, "email");
  assert.equal(m.digest.summarizeHistory([]).bestChannel, null);
});

test("digest link is isolated like the feeds", async () => {
  assert.equal((await fetchDigest("1-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA")).status, 404);
  assert.equal((await fetchDigest(m.feed.feedKey(CARTER, "calendar"))).status, 404, "a calendar key must not open the digest");
  assert.equal((await fetchDigest(m.feed.feedKey(AGENT, "digest"))).status, 404);
});

test("digest shows history, the week's count, dormant partners, and nothing from another city", async () => {
  const res = await fetchDigest(m.feed.feedKey(CARTER, "digest"));
  assert.equal(res.status, 200);
  const d = res.body;
  assert.match(d, /page 1 of 1/);
  assert.match(d, /### Rodey Law Firm #1 · Contacted/);
  assert.match(d, /phone 505-555-0101/);
  assert.match(d, /contact: Dana Reyes \(HR Director\) · 505-555-0199 · prefers Email/);
  assert.match(d, /task: due \d{4}-\d{2}-\d{2} \(overdue 2d\)/);
  assert.match(d, /history: 5 touches · 3 since last response · last response \d{4}-\d{2}-\d{2} · last touch \d{4}-\d{2}-\d{2} dm \(Left Voicemail\)/);
  assert.match(d, /channels \(tries\/responses\): .*email 3\/1.*best: email/);
  assert.match(d, /note \d{4}-\d{2}-\d{2}: IM: congrats on the award/);
  assert.doesNotMatch(d, /system flip/, "system-written activities are not history");
  assert.match(d, /## Dormant engaged businesses[\s\S]*Quiet Partner Gym #2 · Active Partner/);
  assert.match(d, /Follow-ups: 1 overdue/);
  assert.doesNotMatch(d, /Texas Gym/);
  assert.doesNotMatch(d, /Cold Untouched/, "untouched cold prospects stay out");
  assert.match(d, /END OF PAGE\n$/);
});

test("weekly count follows the real channel", () => {
  const w = m.digest.countWeek([
    { occurredAt: "x", type: "Phone Call", outcome: "No Answer", notes: null },
    { occurredAt: "x", type: "Phone Call", outcome: "Left Voicemail", notes: "E: a" },
    { occurredAt: "x", type: "Phone Call", outcome: "Left Voicemail", notes: "IM: b" },
    { occurredAt: "x", type: "Note", outcome: null, notes: "n" },
  ]);
  assert.deepEqual(w, { call: 1, email: 1, dm: 1, text: 0, visit: 0, touchpoints: 3 });
});
