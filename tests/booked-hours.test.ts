// Booked hours on the Performance Report's Items Booked / Items Attended:
// end minus start, and nothing at all when only a start time was picked.
import { test } from "node:test";
import assert from "node:assert/strict";
import { bookedMinutes, fmtHours } from "../src/lib/dates";

test("end minus start, in minutes", () => {
  assert.equal(bookedMinutes("2026-12-13T08:30", "2026-12-13T11:30"), 180);
  assert.equal(bookedMinutes("2026-12-16T16:30:00", "2026-12-16T19:15:00"), 165);
  assert.equal(bookedMinutes("2026-12-16 12:00:00", "2026-12-16 12:45:00"), 45);
});

test("only a start time: no hours", () => {
  assert.equal(bookedMinutes("2026-12-13T08:30", null), null);
  assert.equal(bookedMinutes("2026-12-13T08:30", undefined), null);
  assert.equal(bookedMinutes(null, "2026-12-13T11:30"), null);
});

test("no times or backwards: no hours", () => {
  assert.equal(bookedMinutes("2026-12-13", "2026-12-14"), null);
  assert.equal(bookedMinutes("2026-12-13T11:30", "2026-12-13T08:30"), null);
  assert.equal(bookedMinutes("2026-12-13T11:30", "2026-12-13T11:30"), null);
});

test("wall-clock length across the DST change", () => {
  assert.equal(bookedMinutes("2026-03-07T20:00", "2026-03-08T04:00"), 480);
});

test("formatting", () => {
  assert.equal(fmtHours(180), "3h");
  assert.equal(fmtHours(165), "2h 45m");
  assert.equal(fmtHours(45), "45m");
  assert.equal(fmtHours(null), "—");
});
