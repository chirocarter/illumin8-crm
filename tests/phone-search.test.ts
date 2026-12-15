// Searching by phone number: stored numbers are "(505) 555-0123", but people
// type them every which way. Runs against a throwaway in-memory SQLite built
// from the real migrations, so the SQL is the SQL production runs.
import { test } from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import * as schema from "../src/db/schema";
import { phoneMatches, phoneQueryDigits } from "../src/lib/phone";
import { phoneContains } from "../src/lib/phone-sql";

const sqlite = new Database(":memory:");
const db = drizzle(sqlite, { schema });
migrate(db, { migrationsFolder: "drizzle" });
db.insert(schema.accounts).values([
  { name: "Formatted", phone: "(505) 555-0123" },
  { name: "Raw import", phone: "+1 505.264.7341" },
  { name: "No phone", phone: null },
]).run();

const find = (q: string) => {
  const digits = phoneQueryDigits(q);
  if (!digits) return [];
  return db.select({ name: schema.accounts.name }).from(schema.accounts)
    .where(phoneContains(schema.accounts.phone, digits)).all().map((r) => r.name);
};

test("phoneQueryDigits only treats phone-shaped queries as phone numbers", () => {
  assert.equal(phoneQueryDigits("5055550123"), "5055550123");
  assert.equal(phoneQueryDigits("(505) 555-0123"), "5055550123");
  assert.equal(phoneQueryDigits("+1 505 555 0123"), "5055550123");
  assert.equal(phoneQueryDigits("555-0123"), "5550123");
  assert.equal(phoneQueryDigits("0123"), "0123");
  assert.equal(phoneQueryDigits("12"), null);
  assert.equal(phoneQueryDigits("Studio 54"), null);
  assert.equal(phoneQueryDigits(""), null);
});

test("any way of typing the number finds the stored one", () => {
  for (const q of ["5055550123", "505-555-0123", "505.555.0123", "(505) 555-0123", "+1 (505) 555-0123", "555-0123", "0123"]) {
    assert.deepEqual(find(q), ["Formatted"], q);
  }
  assert.deepEqual(find("505 264 7341"), ["Raw import"]);
  assert.deepEqual(find("505"), ["Formatted", "Raw import"]);
  assert.deepEqual(find("9999999"), []);
});

test("phoneMatches (the in-browser filter) agrees with the SQL", () => {
  assert.ok(phoneMatches("(505) 555-0123", phoneQueryDigits("505.555.0123")));
  assert.ok(!phoneMatches(null, phoneQueryDigits("505")));
  assert.ok(!phoneMatches("(505) 555-0123", null));
});
