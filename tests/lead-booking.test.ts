// "Booked appointment" on the New Lead form: what gets read off the form, and
// the appointment row it turns into.
import { test } from "node:test";
import assert from "node:assert/strict";
import { appointmentForLead, leadStatusAfterBooking, readBooking } from "../src/lib/lead-booking";

const form = (fields: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  return fd;
};

const lead = {
  id: 7, firstName: "Ana", lastName: "Lopez", source: "Event", eventId: 3,
  campaignId: 2, accountId: 9, preferredLocationId: 1,
};

test("box not ticked: no appointment", () => {
  assert.equal(readBooking(form({ apptAt: "2026-12-01T09:00", apptCharged: "49" })), null);
});

test("ticked, past date, charged and collected", () => {
  const b = readBooking(form({ bookedAppt: "on", apptAt: "2026-11-20T09:30", apptCharged: "$1,049.50", apptCollected: "on" }))!;
  assert.deepEqual(b, { booked: true, scheduledAt: "2026-11-20T09:30", revenue: 1049.5, collected: true });
  const a = appointmentForLead(lead, b);
  assert.equal(a.leadId, 7);
  assert.equal(a.eventId, 3);
  assert.equal(a.campaignId, 2);
  assert.equal(a.accountId, 9);
  assert.equal(a.locationId, 1);
  assert.equal(a.personName, "Ana Lopez");
  assert.equal(a.status, "Booked");
  assert.equal(a.revenue, 1049.5);
  assert.equal(a.collected, true);
});

test("ticked with nothing else filled: $0, not collected, no date", () => {
  const b = readBooking(form({ bookedAppt: "on" }))!;
  const a = appointmentForLead(lead, b);
  assert.equal(a.scheduledAt, null);
  assert.equal(a.revenue, 0);
  assert.equal(a.collected, false);
});

test("bad amount is ignored, not saved as NaN", () => {
  assert.equal(readBooking(form({ bookedAppt: "on", apptCharged: "abc" }))!.revenue, null);
  assert.equal(readBooking(form({ bookedAppt: "on", apptCharged: "-5" }))!.revenue, null);
});

test("lead status moves up to Booked, but never backwards", () => {
  assert.equal(leadStatusAfterBooking("Not Contacted"), "Booked");
  assert.equal(leadStatusAfterBooking("Interested"), "Booked");
  assert.equal(leadStatusAfterBooking("Showed"), "Showed");
  assert.equal(leadStatusAfterBooking("Rescheduled"), "Rescheduled");
});
