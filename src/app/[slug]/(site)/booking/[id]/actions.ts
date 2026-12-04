"use server";

import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import type { FormState } from "@/components/action-form";
import { localDate } from "@/lib/availability";
import { bookingDetails, candidatesAt, loadAvailability, newManageToken, notify, SLOT_TAKEN, tokenMatches } from "@/lib/booking";
import { pool, transaction } from "@/lib/db";
import { getPublicTenant } from "../../data";

const INVALID = { error: "This link is no longer valid. Use the link in your most recent email." };

/** The manage-link token is the only authorisation here: checked in constant time on every action. */
async function load(slug: string, id: string, token: string) {
  const t = await getPublicTenant(slug);
  if (!t || !z.uuid().safeParse(id).success) return null;
  const b = await bookingDetails(pool, t.id, id);
  return b && tokenMatches(token, b.manage_token_hash) ? { t, b } : null;
}

/** FR-33: customer cancels, as long as it's still before the min-notice cut-off. */
export async function cancelBooking(slug: string, id: string, token: string): Promise<FormState> {
  const x = await load(slug, id, token);
  if (!x) return INVALID;
  const { rowCount } = await pool.query(
    `update bookings b set status = 'cancelled', cancelled_at = now()
       from tenants t where t.id = b.tenant_id and b.tenant_id = $1 and b.id = $2 and b.status in ('booked','confirmed')
        and b.start_at > now() + make_interval(mins => t.min_notice_min)`,
    [x.t.id, id],
  );
  if (!rowCount) return { error: "This booking can't be cancelled online any more. Please contact the salon." };
  after(() => notify(pool, x.t.id, id, "cancelled_by_customer"));
  redirect(`/${slug}/booking/${id}?t=${token}`);
}

/** FR-33: same service and staff member, new time. The token rotates, so older links stop working. */
export async function rescheduleBooking(slug: string, id: string, token: string, slot: string): Promise<FormState> {
  const x = await load(slug, id, token);
  if (!x) return INVALID;
  if (!z.iso.datetime().safeParse(slot).success) return { error: "Pick a time again." };
  const { t, b } = x;
  const start = new Date(slot);
  const next = newManageToken();
  try {
    const ok = await transaction(async (db) => {
      const a = await loadAvailability(db, t, b.service_id, b.staff_id, localDate(start, t.timezone), id);
      if (!a || !candidatesAt(a.input, start).includes(b.staff_id)) return false;
      const { rowCount } = await db.query(
        `with b as (
           update bookings set start_at = $3, end_at = $3::timestamptz + make_interval(mins => $4)
            where tenant_id = $1 and id = $2 and status in ('booked','confirmed') and start_at > now() + make_interval(mins => $6)
            returning appointment_id)
         update appointments a set manage_token_hash = $5, reminder_sent_at = null from b where a.tenant_id = $1 and a.id = b.appointment_id`,
        [t.id, id, start, a.service.duration_min, next.hash, t.min_notice_min],
      );
      return rowCount === 1;
    });
    if (!ok) return { error: SLOT_TAKEN };
  } catch (e) {
    if ((e as { code?: string }).code === "23P01") return { error: SLOT_TAKEN };
    throw e;
  }
  after(() => notify(pool, t.id, id, "rescheduled_by_customer", next.token));
  redirect(`/${slug}/booking/${id}?t=${next.token}&moved=1`);
}
