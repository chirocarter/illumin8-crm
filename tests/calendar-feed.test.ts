// Private Google Calendar feeds: the signed link, what each feed carries, and
// what it must never carry (another city, AI candidates awaiting review,
// canceled events, agent identities).
//
// Same isolation as the other suites: a throwaway in-memory SQLite database
// built from the real migrations, injected as globalThis.__db.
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
  feed: await import("@/lib/calendar-feed"),
  GET: (await import("@/app/api/calendar-feed/[kind]/[key]/route")).GET,
  dates: await import("@/lib/dates"),
});
let m: Awaited<ReturnType<typeof load>>;

const run = (sql: string, ...args: unknown[]) => sqlite.prepare(sql).run(...args);
const ABQ = 1, MCK = 2, CARTER = 1, AGENT = 2;
let today = "";

async function fetchFeed(kind: string, key: string) {
  const req = new NextRequest(`https://crm.test/api/calendar-feed/${kind}/${key}`);
  const res = await m.GET(req, { params: Promise.resolve({ kind, key }) });
  return { status: res.status, type: res.headers.get("content-type"), body: await res.text() };
}
/** Unfold RFC 5545 continuation lines so assertions can match whole values. */
const unfold = (ics: string) => ics.replace(/\r\n /g, "");

before(async () => {
  m = await load();
  assert.equal(m.dbModule.db, testDb, "routes must be running on the throwaway database");
  today = m.dates.todayISO();
  const inDays = (n: number) => m.dates.addDays(today, n);

  run("insert into cities (id, name) values (?, 'McKinney')", MCK); // Albuquerque (id 1) comes from migration 0007
  run("insert into users (id, email, name, password_hash, role, city_id) values (?, 'carter@x.test', 'Carter', 'x', 'admin', ?)", CARTER, ABQ);
  run("insert into users (id, email, name, password_hash, role, city_id) values (?, 'agent@x.test', 'Agent', 'x', 'agent', ?)", AGENT, ABQ);
  run("insert into accounts (id, name, phone, city_id) values (1, 'Rodey Law Firm', '505-555-0101', ?)", ABQ);
  run("insert into accounts (id, name, city_id) values (2, 'Texas Gym', ?)", MCK);
  run("insert into contacts (id, first_name, last_name, title, account_id, phone) values (1, 'Dana', 'Reyes', 'HR Director', 1, '505-555-0199')");

  // Events: booked (show), idea (tentative), canceled (hide), AI pending (hide), other city (hide)
  run("insert into events (id, name, type, starts_at, ends_at, status, account_id, city_id) values (1, 'Rodey Lunch, Learn', 'Lunch and Learn', ?, ?, 'Booked', 1, ?)", `${inDays(3)}T12:00`, `${inDays(3)}T13:00`, ABQ);
  run("insert into events (id, name, type, starts_at, status, city_id) values (2, 'Maybe Expo', 'Expo / Booth', ?, 'Idea', ?)", `${inDays(10)}T09:00`, ABQ);
  run("insert into events (id, name, type, starts_at, status, city_id) values (3, 'Canceled Talk', 'Lunch and Learn', ?, 'Canceled', ?)", `${inDays(4)}T09:00`, ABQ);
  run("insert into events (id, name, type, starts_at, status, ai_review_status, city_id) values (4, 'AI Candidate Fair', 'Community Event', ?, 'Idea', 'Pending', ?)", `${inDays(5)}T09:00`, ABQ);
  run("insert into events (id, name, type, starts_at, status, city_id) values (5, 'McKinney Fair', 'Community Event', ?, 'Booked', ?)", `${inDays(5)}T09:00`, MCK);
  run("insert into events (id, name, type, starts_at, status, city_id) values (6, 'Team sync', 'Meeting', ?, 'Booked', ?)", `${inDays(1)}T08:30`, ABQ);

  // Tasks + last activity + stale deal
  run("insert into tasks (id, title, due_date, status, account_id, contact_id, city_id) values (1, 'Follow up', ?, 'Open', 1, 1, ?)", today, ABQ);
  run("insert into tasks (id, title, due_date, status, city_id) values (2, 'Done already', ?, 'Completed', ?)", today, ABQ);
  run("insert into tasks (id, title, due_date, status, account_id, city_id) values (3, 'Call Texas', ?, 'Open', 2, ?)", today, MCK);
  run("insert into activities (type, outcome, account_id, occurred_at, notes, city_id) values ('Phone Call', 'Left Voicemail', 1, ?, 'E: sent recap + Q1 dates', ?)", `${inDays(-2)}T10:00:00`, ABQ);
  run("insert into opportunities (id, name, account_id, stage, stage_changed_at, city_id) values (1, 'Rodey wellness talk', 1, 'Interested', ?, ?)", `${inDays(-30)} 09:00:00`, ABQ);
  run("insert into opportunities (id, name, account_id, stage, stage_changed_at, city_id) values (2, 'Fresh deal', 1, 'Contacted', ?, ?)", `${inDays(-2)} 09:00:00`, ABQ);
});

test("feed keys verify only for their own user and feed kind", () => {
  const key = m.feed.feedKey(CARTER, "calendar", "s3cret");
  assert.equal(m.feed.verifyFeedKey(key, "calendar", "s3cret"), CARTER);
  assert.equal(m.feed.verifyFeedKey(`${key}.ics`, "calendar", "s3cret"), CARTER);
  assert.equal(m.feed.verifyFeedKey(key, "followups", "s3cret"), null, "a calendar key must not open the follow-ups feed");
  assert.equal(m.feed.verifyFeedKey(key, "calendar", "other"), null, "a different secret invalidates every link");
  assert.equal(m.feed.verifyFeedKey(key.replace(/^1-/, "2-"), "calendar", "s3cret"), null, "swapping the user id breaks the signature");
  assert.equal(m.feed.verifyFeedKey("garbage", "calendar", "s3cret"), null);
});

test("ICS text is escaped and folded to 75 octets", () => {
  assert.equal(m.feed.escapeText("a,b;c\\d\ne"), "a\\,b\\;c\\\\d\\ne");
  const long = "DESCRIPTION:" + "é".repeat(80);
  for (const line of m.feed.foldLine(long).split("\r\n")) assert.ok(Buffer.byteLength(line) <= 75);
  assert.equal(m.feed.foldLine(long).replace(/\r\n /g, ""), long);
});

test("unknown, forged and agent keys answer 404", async () => {
  assert.equal((await fetchFeed("calendar", "1-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA.ics")).status, 404);
  assert.equal((await fetchFeed("bogus", m.feed.feedKey(CARTER, "calendar"))).status, 404);
  assert.equal((await fetchFeed("calendar", m.feed.feedKey(AGENT, "calendar"))).status, 404);
  assert.equal((await fetchFeed("calendar", m.feed.feedKey(99, "calendar"))).status, 404, "a deleted user's link stops working");
});

test("calendar feed: booked and tentative events in the user's city, nothing hidden leaks", async () => {
  const res = await fetchFeed("calendar", `${m.feed.feedKey(CARTER, "calendar")}.ics`);
  assert.equal(res.status, 200);
  assert.match(res.type ?? "", /text\/calendar/);
  const ics = unfold(res.body);
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /SUMMARY:Rodey Lunch\\, Learn \(Lunch and Learn\)/);
  assert.match(ics, /DTSTART;TZID=America\/Denver:\d{8}T120000/);
  assert.match(ics, /DTEND;TZID=America\/Denver:\d{8}T130000/);
  assert.match(ics, /Business: Rodey Law Firm/);
  assert.match(ics, /UID:event-2@crm\.test[\s\S]*?STATUS:TENTATIVE/, "Idea-stage events are tentative");
  assert.match(ics, /SUMMARY:Team sync\r\n/, "meetings keep their plain name");
  assert.doesNotMatch(ics, /Canceled Talk/);
  assert.doesNotMatch(ics, /AI Candidate Fair/, "AI candidates awaiting review are not commitments");
  assert.doesNotMatch(ics, /McKinney Fair/, "another city's events stay out");
  assert.doesNotMatch(ics, /UID:task-/, "follow-ups live in their own feed");
});

test("follow-ups feed: open tasks with call details, plus a stale-deal flag", async () => {
  const res = await fetchFeed("followups", m.feed.feedKey(CARTER, "followups"));
  assert.equal(res.status, 200);
  const ics = unfold(res.body);
  assert.match(ics, /SUMMARY:Follow up · Rodey Law Firm/);
  assert.match(ics, new RegExp(`DTSTART;VALUE=DATE:${today.replace(/-/g, "")}`));
  assert.match(ics, /Business: Rodey Law Firm · 505-555-0101/);
  assert.match(ics, /Contact: Dana Reyes \(HR Director\) · 505-555-0199/);
  assert.match(ics, /Last activity \d{4}-\d{2}-\d{2}: Phone Call · Left Voicemail · E: sent recap \+ Q1 dates/);
  assert.doesNotMatch(ics, /Done already/);
  assert.doesNotMatch(ics, /Call Texas/, "another city's tasks stay out");
  assert.match(ics, /SUMMARY:CRM flags: 1 stale deal\r\n/);
  assert.match(ics, /Rodey wellness talk · Rodey Law Firm/);
  assert.doesNotMatch(ics, /Fresh deal/);
});
