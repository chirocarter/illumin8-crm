"use client";

// The "Booked appointment" part of the New Lead form. Ticking the box opens
// the appointment date & time, the amount charged, and whether it's already
// been collected. Unticked, nothing extra is sent and no appointment is made.
import { useState } from "react";
import { DateTimeField } from "@/components/DateTimeField";

const input =
  "w-full rounded-xl border border-line bg-card px-3.5 py-2 text-sm outline-none transition-shadow focus:border-accent focus:ring-2 focus:ring-accent-soft placeholder:text-faint";
const box = "h-4 w-4 accent-[#d97706]";

export function BookedApptFields() {
  const [booked, setBooked] = useState(false);
  return (
    <div className="rounded-xl border border-line p-4 md:col-span-2">
      <label className="flex items-center gap-2 text-sm font-medium text-ink">
        <input type="checkbox" name="bookedAppt" checked={booked}
          onChange={(e) => setBooked(e.target.checked)} className={box} />
        Booked appointment
      </label>
      {booked && (
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div className="md:col-span-2">
            <span className="mb-1.5 block text-[0.8rem] font-medium text-soft">Appointment date &amp; time</span>
            <DateTimeField name="apptAt" emptyLabel="Pick the day they booked for" />
          </div>
          <label className="block">
            <span className="mb-1.5 block text-[0.8rem] font-medium text-soft">Money charged ($)</span>
            <input name="apptCharged" type="number" min="0" step="0.01" inputMode="decimal"
              placeholder="0" className={input} />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-[0.8rem] font-medium text-soft">Money collected?</span>
            <span className="flex h-[38px] items-center gap-2 text-sm text-soft">
              <input type="checkbox" name="apptCollected" className={box} />
              Yes, already collected
            </span>
          </label>
        </div>
      )}
    </div>
  );
}
