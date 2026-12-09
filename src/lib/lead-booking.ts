// "Booked appointment" on the New Lead form (used after an event, often days
// later). When the box is ticked, the lead gets a real appointment row — the
// same one the Appointments page makes — so it counts everywhere appointments
// already count: the event's Appointments / Collected numbers, and reports.

type Fields = {
  booked: boolean;
  scheduledAt: string | null;
  revenue: number | null;
  collected: boolean;
};

type LeadLike = {
  id: number;
  firstName: string;
  lastName: string;
  source: string | null;
  eventId: number | null;
  campaignId: number | null;
  accountId: number | null;
  preferredLocationId: number | null;
};

/** Read the booking fields off the form. Returns null when the box isn't ticked. */
export function readBooking(fd: FormData): Fields | null {
  const get = (k: string) => {
    const v = fd.get(k);
    return typeof v === "string" && v.trim() ? v.trim() : null;
  };
  const on = (k: string) => ["on", "true", "1"].includes(get(k) ?? "");
  if (!on("bookedAppt")) return null;
  const amount = get("apptCharged");
  const n = amount === null ? null : Number(amount.replace(/[$,]/g, ""));
  return {
    booked: true,
    scheduledAt: get("apptAt"),
    revenue: n !== null && Number.isFinite(n) && n >= 0 ? n : null,
    collected: on("apptCollected"),
  };
}

/** The appointment row for a lead that booked. Attribution copied from the lead. */
export function appointmentForLead(lead: LeadLike, b: Fields) {
  return {
    leadId: lead.id,
    personName: `${lead.firstName} ${lead.lastName}`.trim(),
    source: lead.source,
    eventId: lead.eventId,
    campaignId: lead.campaignId,
    accountId: lead.accountId,
    locationId: lead.preferredLocationId,
    scheduledAt: b.scheduledAt,
    status: "Booked",
    revenue: b.revenue ?? 0,
    collected: b.collected,
  };
}

/** Lead statuses that are "behind" Booked and should move up to it. */
const BEFORE_BOOKED = new Set(["Not Contacted", "Contacted", "Interested", "Not Interested"]);

export function leadStatusAfterBooking(current: string): string {
  return BEFORE_BOOKED.has(current) ? "Booked" : current;
}
