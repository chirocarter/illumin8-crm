// The CRM digest: a private, read-only, plain-text summary of one person's
// outreach state, built for an AI morning brief that can't sign in.
//
// It answers the questions a follow-up plan needs and the calendar feeds can't:
// how many times has this business been tried since anyone last picked up, on
// which channel, which channel actually gets answers, who has gone quiet, and
// how far along the week's 100 touchpoints are.
//
// Carter's logging convention (set with the CFO): every touchpoint is logged as
// a Phone Call; emails and Instagram DMs are logged as "Left Voicemail" with the
// real channel as a prefix in the notes — "E: …" for email, "IM: …" for an
// Instagram message. classifyActivity() reads that convention back out.
//
// Pure helpers live at the top so tests don't need a database.

export type Channel = "call" | "email" | "dm" | "text" | "visit" | "other";

/** Outcomes that mean nobody responded yet. */
const NO_RESPONSE = ["No Answer", "Left Voicemail", "Awaiting Reply"];
/** Got a person, but not the one who decides. */
const GATEKEEPER = "Spoke with Gatekeeper";
const VISIT_TYPES = ["In-Person Visit", "Drop Box Visit", "Meeting", "Lunch and Learn", "Screening Event", "Networking"];
/** Face-to-face types that mean you were with them, whatever the outcome. */
const ALWAYS_REACHED = ["Meeting", "Lunch and Learn", "Screening Event", "Networking"];

export type Classified = {
  channel: Channel;
  /** true = a real response; false = no response (yet); null = not a touch (a note). */
  reached: boolean | null;
  gatekeeper: boolean;
};

export function classifyActivity(a: { type: string; outcome: string | null; notes: string | null }): Classified {
  const notes = (a.notes ?? "").trimStart();
  let channel: Channel;
  if (/^E:/i.test(notes)) channel = "email";
  else if (/^IM:/i.test(notes)) channel = "dm";
  else if (["Phone Call", "Voicemail", "Follow-Up"].includes(a.type)) channel = "call";
  else if (a.type === "Email") channel = "email";
  else if (a.type === "Text") channel = "text";
  else if (VISIT_TYPES.includes(a.type)) channel = "visit";
  else channel = "other";

  if (a.type === "Note" || a.type === "Other") return { channel, reached: null, gatekeeper: false };
  if (a.type === "Voicemail") return { channel, reached: false, gatekeeper: false };
  if (ALWAYS_REACHED.includes(a.type)) return { channel, reached: true, gatekeeper: false };
  if (!a.outcome) return { channel, reached: channel === "visit" ? true : false, gatekeeper: false };
  if (NO_RESPONSE.includes(a.outcome)) return { channel, reached: false, gatekeeper: false };
  if (a.outcome === GATEKEEPER) return { channel, reached: false, gatekeeper: true };
  return { channel, reached: true, gatekeeper: false };
}

export type HistoryItem = { occurredAt: string; type: string; outcome: string | null; notes: string | null };

export type History = {
  touches: number;
  /** Consecutive touches without a response, counting back from the latest. */
  attemptsSinceReach: number;
  lastReachedAt: string | null;
  lastTouch: { at: string; channel: Channel; outcome: string | null } | null;
  byChannel: Partial<Record<Channel, { tries: number; reached: number }>>;
  /** The channel with the most responses (ties go to the better response rate); null until anyone has answered. */
  bestChannel: Channel | null;
};

/** Summarise one business's activity history. `items` may be in any order. */
export function summarizeHistory(items: HistoryItem[]): History {
  const sorted = [...items].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  const out: History = { touches: 0, attemptsSinceReach: 0, lastReachedAt: null, lastTouch: null, byChannel: {}, bestChannel: null };
  let streakOpen = true;
  for (const it of sorted) {
    const c = classifyActivity(it);
    if (c.reached === null) continue;
    out.touches++;
    out.lastTouch ??= { at: it.occurredAt, channel: c.channel, outcome: it.outcome };
    const stat = (out.byChannel[c.channel] ??= { tries: 0, reached: 0 });
    stat.tries++;
    if (c.reached) {
      stat.reached++;
      out.lastReachedAt ??= it.occurredAt;
      streakOpen = false;
    } else if (streakOpen) {
      out.attemptsSinceReach++;
    }
  }
  let best: [Channel, { tries: number; reached: number }] | null = null;
  for (const entry of Object.entries(out.byChannel) as [Channel, { tries: number; reached: number }][]) {
    const [, st] = entry;
    if (st.reached === 0) continue;
    if (!best || st.reached > best[1].reached ||
      (st.reached === best[1].reached && st.reached / st.tries > best[1].reached / best[1].tries)) best = entry;
  }
  out.bestChannel = best?.[0] ?? null;
  return out;
}

export type WeekCounts = Record<"call" | "email" | "dm" | "text" | "visit", number> & { touchpoints: number };

/** This week's touchpoints by real channel. Notes and "Other" don't count. */
export function countWeek(items: HistoryItem[]): WeekCounts {
  const w: WeekCounts = { call: 0, email: 0, dm: 0, text: 0, visit: 0, touchpoints: 0 };
  for (const it of items) {
    const c = classifyActivity(it);
    if (c.reached === null || c.channel === "other") continue;
    w[c.channel]++;
    w.touchpoints++;
  }
  return w;
}

/** One line, at most `max` characters, for notes in a digest. */
export function clip(s: string | null | undefined, max = 160): string {
  const flat = (s ?? "").replace(/\s+/g, " ").trim();
  return flat.length > max ? flat.slice(0, max - 1) + "…" : flat;
}
