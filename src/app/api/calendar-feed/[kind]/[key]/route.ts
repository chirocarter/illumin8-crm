import { NextRequest } from "next/server";
import { db } from "@/db";
import { AGENT_ROLE } from "@/lib/taxonomy";
import { FEED_KINDS, buildIcs, icsStamp, verifyFeedKey, type FeedKind } from "@/lib/calendar-feed";
import { calendarItems, followUpItems } from "@/lib/calendar-feed-data";

export const dynamic = "force-dynamic";

/**
 * Private, read-only iCalendar feed for Google Calendar's "From URL".
 *
 * Exempt from the session check in middleware (Google can't send a cookie);
 * the signed key in the path is its only protection, so an unknown or forged
 * key answers 404 — the same as a feed that doesn't exist. Agents never get one.
 */
export async function GET(req: NextRequest, ctx: { params: Promise<{ kind: string; key: string }> }) {
  const { kind, key } = await ctx.params;
  if (!(FEED_KINDS as readonly string[]).includes(kind)) return new Response("Not found", { status: 404 });
  const feedKind = kind as FeedKind;

  const userId = verifyFeedKey(key, feedKind);
  if (userId == null) return new Response("Not found", { status: 404 });
  const user = await db.query.users.findFirst({ where: (u, { eq }) => eq(u.id, userId) });
  if (!user || user.role === AGENT_ROLE) return new Response("Not found", { status: 404 });

  const origin = req.nextUrl.origin;
  const items = feedKind === "calendar"
    ? await calendarItems(user.cityId ?? null, origin)
    : await followUpItems(user.cityId ?? null, origin);

  const body = buildIcs({
    name: feedKind === "calendar" ? "Illumin8 CRM" : "Illumin8 follow-ups",
    host: req.nextUrl.host,
    items,
    stamp: icsStamp(),
  });
  return new Response(body, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `inline; filename="illumin8-${feedKind}.ics"`,
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
