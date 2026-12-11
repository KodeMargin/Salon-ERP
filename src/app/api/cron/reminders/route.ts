import { timingSafeEqual } from "node:crypto";
import { bookingDetails, loadTemplates, newManageToken, notify } from "@/lib/booking";
import { pool } from "@/lib/db";
import { reminder, send } from "@/lib/email";

/**
 * FR-56, 1.66: reminder emails at each of the salon's `reminder_hours` before a visit (default 24), run every 15 min by the
 * "reminders" Vercel Schedule (vercel.json). Claims rows with UPDATE … RETURNING so overlapping or repeated runs can't send
 * twice. A run that finds several offsets due at once (a skipped run, a late booking) sends one email and marks them all.
 * An offset is skipped when the visit was booked inside it: the confirmation went out moments before.
 */
// ponytail: public path + CRON_SECRET; move to a private `function` schedule target once its build-output path is checked with `vercel build`.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  if (!secret || got.length !== want.length || !timingSafeEqual(got, want)) return new Response("Unauthorized", { status: 401 });

  // One reminder per appointment, about its first upcoming line. 15 days covers the longest offset (336 h).
  const { rows } = await pool.query(
    `with first as (
       select distinct on (appointment_id) appointment_id, id, start_at from bookings
        where status in ('booked','confirmed') and start_at > now() and start_at < now() + interval '15 days'
        order by appointment_id, start_at),
     due as (
       select f.appointment_id, f.id, array(
                select h from unnest(t.reminder_hours) h
                 where f.start_at <= now() + make_interval(hours => h) and a.created_at < f.start_at - make_interval(hours => h)
                   and h <> all(a.reminded_hours)) hours
         from first f join appointments a on a.id = f.appointment_id join tenants t on t.id = a.tenant_id
        where 'email_notifications' = any(t.flags)
          and not ('email_notifications' = any(t.disabled_features))
          and not ('email_notifications' = any((select disabled_features from platform_settings))))
     update appointments a set reminded_hours = a.reminded_hours || d.hours from due d
      where a.id = d.appointment_id and cardinality(d.hours) > 0 and not (a.reminded_hours && d.hours)
      returning d.id, a.id appointment_id, a.tenant_id`,
  );
  // The token is only stored hashed, so the reminder carries a fresh one (older links stop working; the email says so).
  // The new hash is saved only once the email went out: a skipped or failed email leaves the customer's old link working.
  let sent = 0;
  for (const r of rows) {
    const token = newManageToken();
    const b = await bookingDetails(pool, r.tenant_id, r.id);
    if (!b || !(await send(pool, "email", b.tenant, reminder(b, token.token, (await loadTemplates(pool, r.tenant_id)).reminder)))) continue;
    await pool.query("update appointments set manage_token_hash = $2 where id = $1", [r.appointment_id, token.hash]);
    sent++;
  }
  // Auto-cancel booked/confirmed visits once next-day midnight passes in the salon's timezone, and email each customer once per visit.
  const { rows: expired } = await pool.query<{ id: string; appointment_id: string; tenant_id: string }>(
    `with expired as (
       update bookings b
          set status = 'cancelled', cancelled_at = now()
         from tenants t
        where t.id = b.tenant_id
          and b.status in ('booked', 'confirmed')
          and (b.start_at at time zone t.timezone)::date < (now() at time zone t.timezone)::date
       returning b.id, b.appointment_id, b.tenant_id, b.start_at
     )
     select distinct on (appointment_id) id, appointment_id, tenant_id
       from expired
      order by appointment_id, start_at`,
  );
  for (const r of expired) {
    await notify(pool, r.tenant_id, r.id, "cancelled_by_salon");
  }

  console.log(`[cron] reminders claimed: ${rows.length}, sent: ${sent}, auto-cancelled: ${expired.length}`);
  // 1.83: notifications are kept 90 days.
  await pool.query("delete from notifications where created_at < now() - interval '90 days'");
  return Response.json({ claimed: rows.length, sent, expired: expired.length });
}
