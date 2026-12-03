import { z } from "zod";
import { bookingDetails, tokenMatches } from "@/lib/booking";
import { pool } from "@/lib/db";
import { ics, manageUrl } from "@/lib/email";

/** FR-34: the booking as an .ics file, behind the same manage-link token. */
export async function GET(req: Request, ctx: RouteContext<"/[slug]/booking/[id]/ics">) {
  const { slug, id } = await ctx.params;
  const token = new URL(req.url).searchParams.get("t") ?? "";
  if (!z.uuid().safeParse(id).success) return new Response("Not found", { status: 404 });
  const { rows } = await pool.query("select id from tenants where slug = $1", [slug]);
  const b = rows[0] && (await bookingDetails(pool, rows[0].id, id));
  if (!b || !tokenMatches(token, b.manage_token_hash)) return new Response("Not found", { status: 404 });
  return new Response(ics(b, manageUrl(b, token)), {
    headers: { "content-type": "text/calendar; charset=utf-8", "content-disposition": 'attachment; filename="booking.ics"', "cache-control": "private, no-store" },
  });
}
