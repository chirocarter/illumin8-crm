import { NextRequest } from "next/server";
import { db } from "@/db";
import { AGENT_ROLE } from "@/lib/taxonomy";
import { verifyFeedKey } from "@/lib/calendar-feed";
import { buildDigest } from "@/lib/crm-digest-data";

export const dynamic = "force-dynamic";

/**
 * Private, read-only CRM digest (plain text) for an AI morning brief.
 *
 * Exempt from the session check in middleware; the signed key in the path is
 * its only protection, exactly like the calendar feeds. Unknown, forged,
 * deleted-user and agent keys answer 404. `?page=N` walks the business list.
 */
export async function GET(req: NextRequest, ctx: { params: Promise<{ key: string }> }) {
  const { key } = await ctx.params;
  const userId = verifyFeedKey(key, "digest");
  if (userId == null) return new Response("Not found", { status: 404 });
  const user = await db.query.users.findFirst({ where: (u, { eq }) => eq(u.id, userId) });
  if (!user || user.role === AGENT_ROLE) return new Response("Not found", { status: 404 });

  const page = Number(req.nextUrl.searchParams.get("page") ?? "1");
  const body = await buildDigest(user.cityId ?? null, req.nextUrl.origin, Number.isFinite(page) ? Math.trunc(page) : 1);
  return new Response(body, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
