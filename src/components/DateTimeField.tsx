"use client";

// Date + time pickers that read the way people talk about time.
//
// The browser's own datetime-local box crams a date, a time and AM/PM into one
// field of tiny segments, shows a different layout on every device, and never
// says back what you picked. These split it into:
//   - quick day buttons (Today, Tomorrow, the next few days) plus a calendar,
//   - a time list in plain 12-hour steps ("9:30 AM"),
//   - a sentence confirming the choice ("Thursday, Dec 11 at 9:30 AM").
// An end time is picked from the same list and shows how long that makes it.
//
// Values stay exactly what the rest of the app already stores and parses:
// "YYYY-MM-DDTHH:mm" (or "" for not set). Use `value`/`onChange` from client
// code, or `name`/`defaultValue` inside a plain server form — a hidden input
// then carries the value.
import { useState } from "react";
import { addDays, todayISO } from "@/lib/dates";

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Earliest and latest slot offered, and the step between them, in minutes. */
const FIRST_SLOT = 6 * 60;
const LAST_SLOT = 22 * 60;
const STEP = 15;

/** Time picked when a day is chosen before any time, so the value is never half-set. */
export const DEFAULT_TIME = "09:00";

const base =
  "w-full rounded-xl border border-line bg-card px-3.5 py-2 text-sm outline-none transition-shadow focus:border-accent focus:ring-2 focus:ring-accent-soft";

function pad(n: number) {
  return n < 10 ? `0${n}` : `${n}`;
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

function fromMinutes(min: number): string {
  return `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
}

/** "9:30 AM" */
export function fmtTime(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  return `${h % 12 || 12}:${pad(m)} ${h >= 12 ? "PM" : "AM"}`;
}

/** "Thursday, Dec 11" (year added when it isn't this year). */
export function fmtDay(iso: string): string {
  const [y, mo, d] = iso.split("-").map(Number);
  const dt = new Date(y, mo - 1, d);
  const sameYear = y === Number(todayISO().slice(0, 4));
  return `${DAY_NAMES[dt.getDay()]}, ${MONTHS[mo - 1]} ${d}${sameYear ? "" : `, ${y}`}`;
}

/** "1 hr 30 min" */
function fmtDuration(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} hr` : `${h} hr ${m} min`;
}

function split(v: string | undefined | null): { date: string; time: string } {
  if (!v) return { date: "", time: "" };
  return { date: v.slice(0, 10), time: v.length >= 16 ? v.slice(11, 16) : "" };
}

/** Every slot in the list, plus the current time if it falls between slots. */
function slots(current: string, from = FIRST_SLOT): number[] {
  const out: number[] = [];
  for (let t = from; t <= LAST_SLOT; t += STEP) out.push(t);
  if (current) {
    const c = toMinutes(current);
    if (!out.includes(c)) out.push(c);
  }
  return out.sort((a, b) => a - b);
}

/** Quick day buttons. "future" for things being booked, "past" for things that happened. */
function quickDays(direction: "future" | "past"): { label: string; iso: string }[] {
  const today = todayISO();
  if (direction === "past") {
    return [
      { label: "Today", iso: today },
      { label: "Yesterday", iso: addDays(today, -1) },
      ...[2, 3].map((n) => {
        const iso = addDays(today, -n);
        return { label: fmtDay(iso).split(",")[0].slice(0, 3), iso };
      }),
    ];
  }
  return [
    { label: "Today", iso: today },
    { label: "Tomorrow", iso: addDays(today, 1) },
    ...[2, 3, 4, 5, 6].map((n) => {
      const iso = addDays(today, n);
      return { label: `${fmtDay(iso).split(",")[0].slice(0, 3)} ${Number(iso.slice(8))}`, iso };
    }),
  ];
}

const chip = (on: boolean) =>
  `rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
    on ? "border-accent bg-accent-soft text-accent-deep" : "border-line bg-card text-soft hover:border-faint"}`;

type Common = {
  /** Form field name. When set, a hidden input carries the value for plain forms. */
  name?: string;
  value?: string;
  defaultValue?: string;
  onChange?: (v: string) => void;
  /** Extra classes for the date and time boxes (e.g. the wizard's larger inputs). */
  inputClassName?: string;
};

/** Hold the value itself when nobody passes `value` — the plain-form case. */
function useMaybeControlled(value: string | undefined, defaultValue: string | undefined, onChange?: (v: string) => void) {
  const [own, setOwn] = useState(defaultValue ?? "");
  const current = value !== undefined ? value : own;
  const set = (v: string) => {
    if (value === undefined) setOwn(v);
    onChange?.(v);
  };
  return [current, set] as const;
}

/** A date and a start time. */
export function DateTimeField({
  name, value, defaultValue, onChange, inputClassName = "", direction = "future",
  autoFocus, emptyLabel = "Not set",
}: Common & {
  direction?: "future" | "past";
  autoFocus?: boolean;
  /** What the confirmation line says while nothing is picked. */
  emptyLabel?: string;
}) {
  const [v, set] = useMaybeControlled(value, defaultValue, onChange);
  const { date, time } = split(v);
  const pickDate = (d: string) => set(d ? `${d}T${time || DEFAULT_TIME}` : "");
  const pickTime = (t: string) => set(date ? `${date}T${t}` : "");
  const box = `${base} ${inputClassName}`;

  return (
    <div className="space-y-2">
      {name && <input type="hidden" name={name} value={v} />}
      <div className="flex flex-wrap gap-1.5">
        {quickDays(direction).map((q) => (
          <button key={q.iso} type="button" className={chip(date === q.iso)} onClick={() => pickDate(q.iso)}>
            {q.label}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-[1.3fr_1fr] gap-2">
        <input type="date" aria-label="Date" autoFocus={autoFocus} value={date}
          onChange={(e) => pickDate(e.target.value)} className={box} />
        <select aria-label="Time" value={time} disabled={!date}
          onChange={(e) => pickTime(e.target.value)} className={`${box} appearance-none disabled:opacity-50`}>
          {!date && <option value="">Time</option>}
          {slots(time).map((m) => {
            const t = fromMinutes(m);
            return <option key={t} value={t}>{fmtTime(t)}</option>;
          })}
        </select>
      </div>
      <p className="flex items-center justify-between gap-2 text-xs">
        <span className={date ? "font-medium text-ink" : "text-faint"}>
          {date ? `${fmtDay(date)} at ${fmtTime(time || DEFAULT_TIME)}` : emptyLabel}
        </span>
        {date && (
          <button type="button" onClick={() => set("")} className="text-faint hover:text-ink">Clear</button>
        )}
      </p>
    </div>
  );
}

/**
 * An end time on the same day as `start`, listed with the length it makes
 * ("10:30 AM · 1 hr 30 min"). Disabled until there is a start.
 */
export function EndTimeField({
  name, value, defaultValue, onChange, inputClassName = "", start,
}: Common & { start: string }) {
  const [v, set] = useMaybeControlled(value, defaultValue, onChange);
  const s = split(start);
  const startMin = s.time ? toMinutes(s.time) : null;
  // An end saved on another day (rare, multi-day events) is kept as is rather
  // than silently pulled onto the start day.
  const e = split(v);
  const otherDay = !!(e.date && s.date && e.date !== s.date);
  const time = !otherDay && e.date ? e.time : "";
  const box = `${base} ${inputClassName} appearance-none disabled:opacity-50`;

  if (otherDay) {
    return (
      <div className="space-y-1">
        {name && <input type="hidden" name={name} value={v} />}
        <p className="text-sm">{fmtDay(e.date)} at {fmtTime(e.time || DEFAULT_TIME)}</p>
        <button type="button" onClick={() => set("")} className="text-xs text-faint hover:text-ink">Clear</button>
      </div>
    );
  }

  return (
    <div className="space-y-1">
      {name && <input type="hidden" name={name} value={time && s.date ? `${s.date}T${time}` : ""} />}
      <select aria-label="End time" value={time} disabled={startMin === null}
        onChange={(ev) => set(ev.target.value && s.date ? `${s.date}T${ev.target.value}` : "")} className={box}>
        <option value="">{startMin === null ? "Pick a start first" : "No end time"}</option>
        {startMin !== null && slots(time, startMin + STEP).filter((m) => m > startMin).map((m) => {
          const t = fromMinutes(m);
          return <option key={t} value={t}>{fmtTime(t)} · {fmtDuration(m - startMin)}</option>;
        })}
      </select>
    </div>
  );
}

/**
 * Start and end together for plain server forms, where the two need to talk
 * to each other: the end list follows the start, and moving the start moves
 * a set end with it so the length stays the same.
 */
export function StartEndFields({
  startName, endName, defaultStart = "", defaultEnd = "", endHint,
}: {
  startName: string; endName: string; defaultStart?: string; defaultEnd?: string; endHint?: string;
}) {
  const [start, setStart] = useState(defaultStart.slice(0, 16));
  const [end, setEnd] = useState(defaultEnd.slice(0, 16));
  const label = "mb-1.5 block text-[0.8rem] font-medium text-soft";

  const changeStart = (next: string) => {
    const a = split(start), b = split(end), n = split(next);
    if (a.time && b.time && a.date === b.date && n.date && n.time) {
      const length = toMinutes(b.time) - toMinutes(a.time);
      const endMin = toMinutes(n.time) + length;
      setEnd(endMin <= 23 * 60 + 45 ? `${n.date}T${fromMinutes(endMin)}` : "");
    } else if (!next) {
      setEnd("");
    }
    setStart(next);
  };

  return (
    <>
      <div>
        <span className={label}>Starts</span>
        <DateTimeField name={startName} value={start} onChange={changeStart} />
      </div>
      <div>
        <span className={label}>Ends</span>
        <EndTimeField name={endName} value={end} onChange={setEnd} start={start} />
        {endHint && <span className="mt-1 block text-xs text-faint">{endHint}</span>}
      </div>
    </>
  );
}
