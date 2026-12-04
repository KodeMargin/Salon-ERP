import { timingSafeEqual } from "node:crypto";
import { bookingDetails, newManageToken } from "@/lib/booking";
import { pool } from "@/lib/db";
import { reminder, send } from "@/lib/email";

/**
 * FR-56: 24 h reminders, run every 15 min by the "reminders" Vercel Schedule (vercel.json).
 * Claims rows with UPDATE … RETURNING so overlapping or repeated runs can't send twice (at most once per booking).
 * The window catches up after a skipped run; bookings made less than 24 h ahead already got their confirmation.
 */
// ponytail: public path + CRON_SECRET; move to a private `function` schedule target once its build-output path is checked with `vercel build`.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  if (!secret || got.length !== want.length || !timingSafeEqual(got, want)) return new Response("Unauthorized", { status: 401 });

  // One reminder per appointment, about its first upcoming line.
  const { rows } = await pool.query(
    `with first as (
       select distinct on (appointment_id) appointment_id, id, start_at from bookings
        where status in ('booked','confirmed') and start_at between now() and now() + interval '24 hours'
        order by appointment_id, start_at)
     update appointments a set reminder_sent_at = now() from first f
      where a.id = f.appointment_id and a.reminder_sent_at is null and a.created_at < f.start_at - interval '24 hours'
      returning f.id, a.id appointment_id, a.tenant_id`,
  );
  // The token is only stored hashed, so the reminder carries a fresh one (older links stop working; the email says so).
  // The new hash is saved only once the email went out: a skipped or failed email leaves the customer's old link working.
  let sent = 0;
  for (const r of rows) {
    const token = newManageToken();
    const b = await bookingDetails(pool, r.tenant_id, r.id);
    if (!b || !(await send(pool, "email", b.tenant, reminder(b, token.token)))) continue;
    await pool.query("update appointments set manage_token_hash = $2 where id = $1", [r.appointment_id, token.hash]);
    sent++;
  }
  console.log(`[cron] reminders claimed: ${rows.length}, sent: ${sent}`);
  return Response.json({ claimed: rows.length, sent });
}
