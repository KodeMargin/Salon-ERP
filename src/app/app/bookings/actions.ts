"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import type { FormState } from "@/components/action-form";
import { localToUtc } from "@/lib/availability";
import { candidatesAt, findOrCreateCustomer, insertBooking, loadAvailability, newManageToken, notify, type Rules } from "@/lib/booking";
import { getTenantContext, requirePermission } from "@/lib/auth/server";
import { toE164, type CountryCode } from "@/lib/country";
import { pool, withUser, type Db } from "@/lib/db";
import { checkbox, firstIssue, optional, optionalEmail } from "@/lib/validation";
import { STATUSES, UPCOMING } from "./status";

const isUuid = (id: string) => z.uuid().safeParse(id).success;
const conflict = (e: unknown) => (e as { code?: string }).code === "23P01";
const OVERLAP = { error: "That staff member already has a booking at that time." };

async function rules(db: Db, tenantId: string) {
  const { rows } = await db.query<Rules>(
    "select id, timezone, slot_interval_min, min_notice_min, max_advance_days, buffer_min from tenants where id = $1", [tenantId]);
  return rows[0];
}

/**
 * Owner-side check: is the staff member free (hours, time off, bookings + buffer, closures, assigned to the service)?
 * Unlike the public page it ignores min notice, max advance and the slot grid: walk-ins and odd times are fine.
 */
async function isFree(db: Db, t: Rules, serviceId: string, staffId: string, start: Date, date: string, excludeId: string | null) {
  const a = await loadAvailability(db, t, serviceId, staffId, date, excludeId);
  if (!a) return { service: null, free: false };
  const input = { ...a.input, slotIntervalMin: 1, minNoticeMin: 0, maxAdvanceDays: 100_000, now: new Date(0) };
  return { service: a.service, free: candidatesAt(input, start).includes(staffId) };
}

const NOT_FREE =
  "This staff member isn't free then (outside their hours, time off, another booking or its buffer, a closure, or not assigned to this service). Tick “Book anyway” to override.";

const when = z.object({
  date: z.iso.date("Pick a date."),
  time: z.string().regex(/^\d{2}:\d{2}$/, "Pick a time."),
  staffId: z.uuid("Pick a staff member."),
  override: checkbox,
});

/**
 * FR-41. Cancelling or un-cancelling needs bookings:cancel. Any other status change needs bookings:update,
 * or my-bookings:update for a booking on your own staff profile.
 */
export async function setStatus(id: string, status: string): Promise<FormState> {
  const { user, tenant, can, staffId } = await getTenantContext();
  // Bound args come from the client: check them like form fields.
  if (!isUuid(id) || !STATUSES.includes(status)) return { error: "Unknown booking." };
  if (status === "cancelled" && !can("bookings:cancel")) return { error: "You don’t have permission to cancel bookings." };
  let notifyCustomer = false;
  try {
    // $6 is null without my-bookings:update, and staff_id = null is never true. RLS limits what's visible on top.
    const { rows } = await withUser(user.id, (c) => c.query(
      `with old as (select status from bookings where tenant_id = $1 and id = $2)
       update bookings set status = $3, cancelled_at = case when $3 = 'cancelled' then now() end
        where tenant_id = $1 and id = $2
          and case when $3 = 'cancelled' or status = 'cancelled' then $4 else $5 or staff_id = $6::uuid end
        returning start_at > now() future, (select status from old) was`,
      [tenant.id, id, status, can("bookings:cancel"), can("bookings:update"), can("my-bookings:update") ? staffId : null],
    ));
    if (!rows.length) return { error: "You can’t change this booking’s status." };
    notifyCustomer = status === "cancelled" && UPCOMING.includes(rows[0].was) && rows[0].future;
  } catch (e) {
    if (conflict(e)) return { error: "That time has been booked since. Move this booking instead." };
    throw e;
  }
  if (notifyCustomer) after(() => notify(pool, tenant.id, id, "cancelled_by_salon"));
  refresh();
  return { ok: "Saved." };
}

/** FR-43 */
export async function saveNote(id: string, _: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requirePermission("bookings:update");
  if (!isUuid(id)) return { error: "Unknown booking." };
  const note = optional(1000).safeParse(form.get("note") ?? "");
  if (!note.success) return { error: "Notes can be at most 1000 characters." };
  await withUser(user.id, (c) => c.query(
    "update appointments set internal_note = $3 where tenant_id = $1 and id = (select appointment_id from bookings where tenant_id = $1 and id = $2)",
    [tenant.id, id, note.data]));
  refresh();
  return { ok: "Note saved." };
}

/** FR-40 (bookings:update): the salon moves a booking (time and/or staff); the customer gets the new time and a new manage link. */
export async function moveBooking(id: string, _: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requirePermission("bookings:update");
  if (!isUuid(id)) return { error: "Unknown booking." };
  const input = when.safeParse(Object.fromEntries(form));
  if (!input.success) return { error: firstIssue(input.error) };
  const w = input.data;
  const start = localToUtc(w.date, Number(w.time.slice(0, 2)) * 60 + Number(w.time.slice(3)), tenant.timezone);
  const token = newManageToken();
  try {
    const result = await withUser(user.id, async (c) => {
      const { rows: [b] } = await c.query(
        `select b.service_id, c.email from bookings b join customers c on c.tenant_id = b.tenant_id and c.id = b.customer_id
          where b.tenant_id = $1 and b.id = $2 and b.status = any($3)`, [tenant.id, id, UPCOMING]);
      if (!b) return { error: "Only bookings that haven't started can be moved." };
      const check = await isFree(c, await rules(c, tenant.id), b.service_id, w.staffId, start, w.date, id);
      if (!check.service) return { error: "Unknown service." };
      if (!check.free && !w.override) return { error: NOT_FREE };
      await c.query(
        `with b as (
           update bookings set start_at = $3, end_at = $3::timestamptz + make_interval(mins => $4), staff_id = $5
            where tenant_id = $1 and id = $2 returning appointment_id)
         update appointments a set manage_token_hash = $6, reminder_sent_at = null from b where a.tenant_id = $1 and a.id = b.appointment_id`,
        [tenant.id, id, start, check.service.duration_min, w.staffId, token.hash],
      );
      return { emailed: Boolean(b.email) };
    });
    if ("error" in result) return result;
    if (result.emailed) after(() => notify(pool, tenant.id, id, "rescheduled_by_salon", token.token));
    refresh();
    return { ok: result.emailed ? "Booking moved. The customer has been emailed." : "Booking moved." };
  } catch (e) {
    if (conflict(e)) return OVERLAP;
    throw e;
  }
}

const manual = when.extend({
  serviceId: z.uuid("Pick a service."),
  name: z.string().trim().min(1, "Enter the customer’s name.").max(100),
  email: optionalEmail,
  phone: z.string().trim().max(30),
  phoneCountry: z.string().max(2),
  note: optional(500),
});

/** FR-39: walk-in / phone booking. Warns when the staff member isn't free; the DB still refuses a real overlap. */
export async function createManualBooking(_: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requirePermission("bookings:create");
  const input = manual.safeParse(Object.fromEntries(form));
  if (!input.success) return { error: firstIssue(input.error) };
  const m = input.data;
  const phone = m.phone ? toE164(m.phone, (m.phoneCountry || undefined) as CountryCode | undefined) : null;
  if (m.phone && !phone) return { error: "Enter a valid phone number: pick its country, or start it with + and the country code." };
  const start = localToUtc(m.date, Number(m.time.slice(0, 2)) * 60 + Number(m.time.slice(3)), tenant.timezone);
  const token = newManageToken();
  let id: string;
  try {
    const result = await withUser(user.id, async (c) => {
      const check = await isFree(c, await rules(c, tenant.id), m.serviceId, m.staffId, start, m.date, null);
      if (!check.service) return { error: "Unknown service." };
      if (!check.free && !m.override) return { error: NOT_FREE };
      const customerId = await findOrCreateCustomer(c, tenant.id, { name: m.name, email: m.email, phone });
      const b = await insertBooking(c, {
        tenantId: tenant.id, customerId, serviceId: m.serviceId, start, durationMin: check.service.duration_min,
        price: check.service.price, source: "manual", note: m.note, tokenHash: token.hash,
      }, [m.staffId]);
      if (!b) throw Object.assign(new Error("overlap"), { code: "23P01" });
      return b.id;
    });
    if (typeof result !== "string") return result;
    id = result;
  } catch (e) {
    if (conflict(e)) return OVERLAP;
    throw e;
  }
  if (m.email) after(() => notify(pool, tenant.id, id, "created_manual", token.token));
  redirect(`/app/calendar?date=${m.date}&booking=${id}`);
}
