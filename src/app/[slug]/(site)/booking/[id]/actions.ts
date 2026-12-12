"use server";

import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import type { FormState } from "@/components/action-form";
import { localDate, plansAt } from "@/lib/availability";
import { bookingDetails, loadAvailability, moveLines, newManageToken, notify, pinnedLines, SLOT_TAKEN, tokenMatches } from "@/lib/booking";
import { pool, transaction } from "@/lib/db";
import { changeCutoffMin, getPublicTenant } from "../../../data";

const INVALID = { error: "This link is no longer valid. Use the link in your most recent email." };
const TOO_LATE = { error: "This booking can't be changed online any more. Please contact the salon." };

/** The manage-link token is the only authorisation here: checked in constant time on every action. */
async function load(slug: string, base: string, id: string, token: string) {
  const t = await getPublicTenant(slug);
  if (!t || !z.uuid().safeParse(id).success || (base !== `/${slug}` && base !== `/${slug}/embed`)) return null;
  const b = await bookingDetails(pool, t.id, id);
  return b && tokenMatches(token, b.manage_token_hash) ? { t, b } : null;
}

/** FR-33: the customer cancels the whole visit, as long as it's still before the cut-off (min notice or the policy window, 1.28). */
export async function cancelBooking(slug: string, base: string, id: string, token: string): Promise<FormState> {
  const x = await load(slug, base, id, token);
  if (!x) return INVALID;
  const { rowCount } = await pool.query(
    `update bookings set status = 'cancelled', cancelled_at = now()
      where tenant_id = $1 and appointment_id = $2 and status in ('booked','confirmed')
        and (select min(start_at) from bookings where appointment_id = $2) > now() + make_interval(mins => $3)`,
    [x.t.id, x.b.appointment_id, changeCutoffMin(x.t)],
  );
  if (!rowCount) return TOO_LATE;
  after(() => notify(pool, x.t.id, id, "cancelled_by_customer"));
  redirect(`${base}/booking/${id}?t=${token}`);
}

/** 1.66: the customer confirms they're coming (the reminder email links here). Booked → confirmed, for the whole visit. */
export async function confirmBooking(slug: string, base: string, id: string, token: string): Promise<FormState> {
  const x = await load(slug, base, id, token);
  if (!x) return INVALID;
  const { rowCount } = await pool.query(
    `update bookings set status = 'confirmed'
      where tenant_id = $1 and appointment_id = $2 and status = 'booked'
        and (start_at at time zone $3)::date >= (now() at time zone $3)::date`,
    [x.t.id, x.b.appointment_id, x.t.timezone],
  );
  if (!rowCount) return TOO_LATE;
  redirect(`${base}/booking/${id}?t=${token}`);
}

/** FR-33: same services (same stylist or any free stylist), new time. The token rotates, so older links stop working. */
export async function rescheduleBooking(slug: string, base: string, id: string, token: string, slot: string, anyStaff = false): Promise<FormState> {
  const x = await load(slug, base, id, token);
  if (!x) return INVALID;
  if (!z.iso.datetime().safeParse(slot).success) return { error: "Pick a time again." };
  const { t, b } = x;
  if (+new Date(b.start_at) <= Date.now() + changeCutoffMin(t) * 60_000 || !["booked", "confirmed"].includes(b.status)) return TOO_LATE;
  const start = new Date(slot);
  const next = newManageToken();
  try {
    const ok = await transaction(async (db) => {
      const reqLines = anyStaff ? b.lines.map((l) => ({ serviceId: l.service_id, staffId: null })) : pinnedLines(b.lines);
      const a = await loadAvailability(db, t, reqLines, localDate(start, t.timezone), b.lines.map((l) => l.id));
      const [plan] = a ? plansAt(a.input, start, 1) : [];
      if (!plan) return false;
      await moveLines(db, t.id, b.lines, plan);
      await db.query("update appointments set manage_token_hash = $3, reminded_hours = '{}' where tenant_id = $1 and id = $2",
        [t.id, b.appointment_id, next.hash]);
      return true;
    });
    if (!ok) return { error: SLOT_TAKEN };
  } catch (e) {
    if ((e as { code?: string }).code === "23P01") return { error: SLOT_TAKEN };
    throw e;
  }
  after(() => notify(pool, t.id, id, "rescheduled_by_customer", next.token));
  redirect(`${base}/booking/${id}?t=${next.token}&moved=1`);
}
