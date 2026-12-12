"use server";

import { randomUUID } from "node:crypto";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import type { FormState } from "@/components/action-form";
import { addDays, isStatusBlockedByExpiry, localToUtc, plansAt, splitPrice } from "@/lib/availability";
import {
  deskRules, findOrCreateCustomer, forcedPlan, insertAppointment, loadAvailability, moveLines, newManageToken, notify,
  type LineRequest, type Rules,
} from "@/lib/booking";
import { requireFeature, requireFeaturePermission } from "@/lib/auth/server";
import { toE164, type CountryCode } from "@/lib/country";
import { pool, withUser, type Db } from "@/lib/db";
import { formatDate, formatPrice } from "@/lib/format";
import { planLimit } from "@/lib/plans";
import { checkbox, firstIssue, optional, optionalEmail } from "@/lib/validation";
import { OPEN, STATUSES, UPCOMING } from "./status";

const isUuid = (id: string) => z.uuid().safeParse(id).success;
const conflict = (e: unknown) => (e as { code?: string }).code === "23P01";
const OVERLAP = { error: "That staff member (or a room or piece of equipment it needs) is already booked then." };
const hhmm = z.string().regex(/^\d{2}:\d{2}$/, "Pick a time.");
const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

async function rules(db: Db, tenantId: string) {
  const { rows } = await db.query<Rules>(
    "select id, timezone, slot_interval_min, min_notice_min, max_advance_days, buffer_min from tenants where id = $1", [tenantId]);
  return rows[0];
}

const NOT_FREE =
  "Not free then (outside working hours, time off, blocked time, another booking or its buffer, a room or piece of equipment in use, a closure, or nobody assigned to the service). Tick “Book anyway” to override.";

/**
 * FR-41, 1.26. Cancelling or un-cancelling needs bookings:cancel. Any other status change needs bookings:update,
 * or my-bookings:update for a booking on your own staff profile. "Arrived" checks in, and "Confirmed" (1.66) confirms, the whole
 * visit (every line you may change).
 */
export async function setStatus(id: string, status: string, _?: FormState, form?: FormData): Promise<FormState> {
  const { user, tenant, can, hasFeature, staffId } = await requireFeature("bookings");
  // Bound args come from the client: check them like form fields.
  if (!isUuid(id) || !STATUSES.includes(status)) return { error: "Unknown booking." };
  if (status === "cancelled" && !can("bookings:cancel")) return { error: "You don’t have permission to cancel bookings." };
  const wantFee = (status === "cancelled" || status === "no_show") && form?.get("chargeFee") === "on"
    && hasFeature("cancellation_policy") && hasFeature("pos") && can("sales:create");
  let notifyCustomer = false;
  let chargedFee = 0;
  try {
    // $6 is null without my-bookings:update, and staff_id = null is never true. RLS limits what's visible on top.
    const result = await withUser(user.id, async (c) => {
      const { rows: [cur] } = await c.query<{ status: string; expired: boolean; appointment_id: string; customer_id: string }>(
        `select status, appointment_id, customer_id, (start_at at time zone $3)::date < (now() at time zone $3)::date expired
           from bookings where tenant_id = $1 and id = $2`,
        [tenant.id, id, tenant.timezone],
      );
      if (!cur) return { error: "You can’t change this booking’s status." };
      if (isStatusBlockedByExpiry(cur.status, status, cur.expired)) {
        return { error: "This booking is past its date and can’t be proceeded or reopened." };
      }
      const { rows } = await c.query(
        `with old as (select status, appointment_id from bookings where tenant_id = $1 and id = $2)
         update bookings set status = $3, cancelled_at = case when $3 = 'cancelled' then now() end
          where tenant_id = $1
            and (id = $2 or ($3 in ('arrived','confirmed','cancelled') and appointment_id = (select appointment_id from old) and status = any($7)))
            and case when $3 = 'cancelled' or status = 'cancelled' then $4 else $5 or staff_id = $6::uuid end
          returning id = $2 self, start_at > now() future, (select status from old) was`,
        [tenant.id, id, status, can("bookings:cancel"), can("bookings:update"), can("my-bookings:update") ? staffId : null, UPCOMING],
      );
      if (!rows.length) return { error: "You can’t change this booking’s status." };
      let fee = 0;
      if (wantFee) {
        const [{ rows: [t] }, { rows: [existingSale] }] = await Promise.all([
          c.query<{ late_cancel_fee: string | null; no_show_fee: string | null; prices_include_tax: boolean }>(
            "select late_cancel_fee, no_show_fee, prices_include_tax from tenants where id = $1", [tenant.id]),
          c.query("select 1 from sales where tenant_id = $1 and appointment_id = $2 and status <> 'void'", [tenant.id, cur.appointment_id]),
        ]);
        const amount = Number(status === "cancelled" ? t?.late_cancel_fee : t?.no_show_fee);
        if (amount > 0 && !existingSale) {
          const amt = amount.toFixed(2);
          const label = status === "cancelled" ? "Late cancellation fee" : "No-show fee";
          const { rows: [sale] } = await c.query<{ id: string }>(
            `insert into sales (tenant_id, appointment_id, customer_id, status, tax_inclusive, subtotal, discount, tax, total)
             values ($1, $2, $3, 'part_paid', $4, $5, 0, 0, $5) returning id`,
            [tenant.id, cur.appointment_id, cur.customer_id, Boolean(t?.prices_include_tax ?? true), amt],
          );
          await c.query(
            `insert into sale_lines (tenant_id, sale_id, position, kind, name, quantity, unit_price, discount, tax_rate, tax, total)
             values ($1, $2, 0, 'fee', $3, 1, $4, 0, 0, 0, $4)`,
            [tenant.id, sale.id, label, amt],
          );
          fee = amount;
        }
      }
      return { rows, fee };
    });
    if ("error" in result) return result;
    const self = result.rows.find((r) => r.self) ?? result.rows[0];
    notifyCustomer = status === "cancelled" && UPCOMING.includes(self.was) && self.future;
    chargedFee = result.fee;
  } catch (e) {
    if (conflict(e)) return { error: "That time has been booked since. Move this booking instead." };
    throw e;
  }
  if (notifyCustomer) after(() => notify(pool, tenant.id, id, "cancelled_by_salon"));
  refresh();
  if (chargedFee > 0) {
    const kind = status === "cancelled" ? "Late cancellation fee" : "No-show fee";
    return { ok: `Saved. ${kind} (${formatPrice(chargedFee, tenant.currency)}) added to customer's outstanding balance.` };
  }
  return { ok: "Saved." };
}

/** 1.22: cancels this visit and every later one in its series. The customer is emailed about this visit only. */
export async function cancelFollowing(id: string): Promise<FormState> {
  const { user, tenant } = await requireFeaturePermission("bookings", "bookings:cancel");
  if (!isUuid(id)) return { error: "Unknown booking." };
  const n = await withUser(user.id, async (c) => (await c.query(
    `with me as (select b.start_at, a.series_id from bookings b join appointments a on a.tenant_id = b.tenant_id and a.id = b.appointment_id
                  where b.tenant_id = $1 and b.id = $2)
     update bookings b set status = 'cancelled', cancelled_at = now() from appointments a, me
      where b.tenant_id = $1 and a.tenant_id = b.tenant_id and a.id = b.appointment_id and a.series_id = me.series_id
        and b.start_at >= me.start_at and b.status = any($3)`,
    [tenant.id, id, UPCOMING])).rowCount);
  if (!n) return { error: "Nothing left to cancel in this series." };
  // ponytail: one email for the visit at hand, not one per visit (up to 52); a "series cancelled" email lists them if asked for.
  after(() => notify(pool, tenant.id, id, "cancelled_by_salon"));
  refresh();
  return { ok: `Cancelled ${n} booking${n === 1 ? "" : "s"}.` };
}

/** FR-43 */
export async function saveNote(id: string, _: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requireFeaturePermission("bookings", "bookings:update");
  if (!isUuid(id)) return { error: "Unknown booking." };
  const note = optional(1000).safeParse(form.get("note") ?? "");
  if (!note.success) return { error: "Notes can be at most 1000 characters." };
  await withUser(user.id, (c) => c.query(
    "update appointments set internal_note = $3 where tenant_id = $1 and id = (select appointment_id from bookings where tenant_id = $1 and id = $2)",
    [tenant.id, id, note.data]));
  refresh();
  return { ok: "Note saved." };
}

const when = z.object({
  date: z.iso.date("Pick a date."),
  time: hhmm,
  staffId: z.uuid("Pick a staff member."),
  override: checkbox,
  scope: z.enum(["this", "following"]).default("this"),
});

/**
 * FR-40 (bookings:update): the salon moves one line (time and/or staff); the customer gets the new time and a new manage link.
 * 1.22 "this and following": later visits of the series move by the same days and local time, staff swapped likewise.
 */
export async function moveBooking(id: string, _: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requireFeaturePermission("bookings", "bookings:update");
  if (!isUuid(id)) return { error: "Unknown booking." };
  const input = when.safeParse(Object.fromEntries(form));
  if (!input.success) return { error: firstIssue(input.error) };
  const w = input.data;
  const start = localToUtc(w.date, toMin(w.time), tenant.timezone);
  const token = newManageToken();
  try {
    const result = await withUser(user.id, async (c) => {
      const { rows: [b] } = await c.query(
        `select b.service_id, b.staff_id, b.start_at, b.end_at, b.appointment_id, a.series_id, c.email,
                to_char(b.start_at at time zone $4, 'YYYY-MM-DD') local_date, to_char(b.start_at at time zone $4, 'HH24:MI') local_time,
                (b.start_at at time zone $4)::date < (now() at time zone $4)::date expired
           from bookings b join customers c on c.tenant_id = b.tenant_id and c.id = b.customer_id
           join appointments a on a.tenant_id = b.tenant_id and a.id = b.appointment_id
          where b.tenant_id = $1 and b.id = $2 and b.status = any($3)`, [tenant.id, id, UPCOMING, tenant.timezone]);
      if (!b) return { error: "Only bookings that haven't started can be moved." };
      if (b.expired) return { error: "This booking is past its date and can’t be rescheduled." };
      const { rows: siblings } = await c.query<{ id: string; service_id: string; staff_id: string; start_at: Date; end_at: Date }>(
        `select id, service_id, staff_id, start_at, end_at from bookings
          where tenant_id = $1 and appointment_id = $2 and status = any($3) order by start_at`,
        [tenant.id, b.appointment_id, UPCOMING],
      );
      const deltaMs = +start - +b.start_at;
      const movedLines = siblings.length ? siblings : [{ id, service_id: b.service_id, staff_id: b.staff_id, start_at: b.start_at, end_at: b.end_at }];
      const reqLines = movedLines.map((l) => ({
        serviceId: l.service_id,
        staffId: l.id === id || l.staff_id === b.staff_id ? w.staffId : l.staff_id,
      }));
      const a = await loadAvailability(c, await rules(c, tenant.id), reqLines, w.date, movedLines.map((l) => l.id));
      if (!a) return { error: "Unknown service." };
      movedLines.forEach((l, idx) => {
        const len = (+l.end_at - +l.start_at) / 60_000;
        a.input.lines[idx] = { ...a.input.lines[idx], durationMin: len, durations: {} };
      });
      const visitStart = new Date(+movedLines[0].start_at + deltaMs);
      if (!plansAt(deskRules(a.input), visitStart, 1).length && !w.override) return { error: NOT_FREE };
      const nextPlan = movedLines.map((l, idx) => ({
        staffId: reqLines[idx].staffId!,
        start: new Date(+l.start_at + deltaMs),
        end: new Date(+l.end_at + deltaMs),
      }));
      await moveLines(c, tenant.id, movedLines, nextPlan);
      await c.query("update appointments set manage_token_hash = $3, reminded_hours = '{}' where tenant_id = $1 and id = $2",
        [tenant.id, b.appointment_id, token.hash]);
      let more = 0;
      if (w.scope === "following" && b.series_id) {
        const dayShift = (Date.parse(w.date) - Date.parse(b.local_date)) / 864e5, minShift = toMin(w.time) - toMin(b.local_time);
        const { rows } = await c.query(
          `select b.id, b.appointment_id, b.staff_id, b.start_at, extract(epoch from b.end_at - b.start_at)::int / 60 len,
                  to_char(b.start_at at time zone $4, 'YYYY-MM-DD') d, to_char(b.start_at at time zone $4, 'HH24:MI') t
             from bookings b join appointments a on a.tenant_id = b.tenant_id and a.id = b.appointment_id
            where b.tenant_id = $1 and a.series_id = $2 and b.start_at > $3 and b.status = any($5) order by b.start_at`,
          [tenant.id, b.series_id, b.start_at, tenant.timezone, UPCOMING]);
        for (const [apptId, lines] of Map.groupBy(rows, (r) => r.appointment_id)) {
          const plan = lines.map((l) => {
            const s = localToUtc(addDays(l.d, dayShift), toMin(l.t) + minShift, tenant.timezone);
            return { staffId: l.staff_id === b.staff_id ? w.staffId : l.staff_id, start: s, end: new Date(+s + l.len * 60_000) };
          });
          await moveLines(c, tenant.id, lines, plan);
          await c.query("update appointments set reminded_hours = '{}' where tenant_id = $1 and id = $2", [tenant.id, apptId]);
          more += lines.length;
        }
      }
      return { emailed: Boolean(b.email), more };
    });
    if ("error" in result) return result;
    if (result.emailed) after(() => notify(pool, tenant.id, id, "rescheduled_by_salon", token.token));
    refresh();
    const also = result.more ? ` ${result.more} later booking${result.more === 1 ? "" : "s"} moved too.` : "";
    return { ok: (result.emailed ? "Booking moved. The customer has been emailed." : "Booking moved.") + also };
  } catch (e) {
    if (conflict(e)) return w.scope === "following" ? { error: "One of the visits clashes with another booking. Nothing was moved." } : OVERLAP;
    throw e;
  }
}

/**
 * 1.20: drag on the calendar. Moves (date, time, staff) or resizes (length) one line, snapped by the browser to the slot grid.
 * No availability check: the desk can book anything the DB allows; a clash (23P01) is refused and the card goes back.
 */
export async function dragBooking(id: string, date: string, time: string, lengthMin: number, staffId: string | null): Promise<FormState> {
  const { user, tenant } = await requireFeaturePermission("bookings", "bookings:update");
  const ok = z.object({ id: z.uuid(), date: z.iso.date(), time: hhmm, lengthMin: z.number().int().min(5).max(720), staffId: z.uuid().nullable() })
    .safeParse({ id, date, time, lengthMin, staffId });
  if (!ok.success) return { error: "That move didn't work. Try again." };
  const start = localToUtc(date, toMin(time), tenant.timezone);
  const token = newManageToken();
  try {
    const r = await withUser(user.id, async (c) => {
      const { rows: [b] } = await c.query(
        `select b.start_at, b.end_at, b.staff_id, b.status, b.appointment_id, c.email,
                (b.start_at at time zone $4)::date < (now() at time zone $4)::date expired
           from bookings b join customers c on c.tenant_id = b.tenant_id and c.id = b.customer_id
          where b.tenant_id = $1 and b.id = $2 and b.status = any($3)`, [tenant.id, id, OPEN, tenant.timezone]);
      if (!b) return { error: "Only bookings that haven't finished can be moved." };
      if (b.expired && UPCOMING.includes(b.status)) return { error: "This booking is past its date and can’t be moved." };
      const moved = +b.start_at !== +start || (staffId !== null && staffId !== b.staff_id);
      if (moved) {
        const { rows: siblings } = await c.query<{ id: string; staff_id: string; start_at: Date; end_at: Date }>(
          `select id, staff_id, start_at, end_at from bookings
            where tenant_id = $1 and appointment_id = $2 and status = any($3) order by start_at`,
          [tenant.id, b.appointment_id, OPEN],
        );
        const deltaMs = +start - +b.start_at;
        const lines = siblings.length ? siblings : [{ id, staff_id: b.staff_id, start_at: b.start_at, end_at: b.end_at }];
        const nextStaff = staffId ?? b.staff_id;
        const plan = lines.map((l) => ({
          staffId: l.id === id || l.staff_id === b.staff_id ? nextStaff : l.staff_id,
          start: new Date(+l.start_at + deltaMs),
          end: l.id === id ? new Date(+start + lengthMin * 60_000) : new Date(+l.end_at + deltaMs),
        }));
        await moveLines(c, tenant.id, lines, plan);
      } else {
        await moveLines(c, tenant.id, [{ id, start_at: b.start_at }], [{ staffId: staffId ?? b.staff_id, start, end: new Date(+start + lengthMin * 60_000) }]);
      }
      const tell = moved && UPCOMING.includes(b.status) && Boolean(b.email);
      if (tell) await c.query("update appointments set manage_token_hash = $3, reminded_hours = '{}' where tenant_id = $1 and id = $2",
        [tenant.id, b.appointment_id, token.hash]);
      return { tell };
    });
    if ("error" in r) return r;
    if (r.tell) after(() => notify(pool, tenant.id, id, "rescheduled_by_salon", token.token));
  } catch (e) {
    if (conflict(e)) return { error: "That time clashes with another booking (or a room or piece of equipment in use). The booking stayed where it was." };
    throw e;
  }
  refresh();
  return { ok: "Moved." };
}

const manual = z.object({
  date: z.iso.date("Pick a date."),
  time: hhmm,
  override: checkbox,
  customerId: z.union([z.literal(""), z.uuid()]).optional(),
  name: z.string().trim().max(100),
  email: optionalEmail,
  phone: z.string().trim().max(30),
  phoneCountry: z.string().max(2),
  note: optional(500),
  repeatWeeks: z.coerce.number().int().min(0).max(12).default(0),
  repeatCount: z.union([z.literal(""), z.coerce.number().int().min(2, "Repeat at least twice.").max(52, "At most 52 visits.")]).default(""),
  repeatUntil: z.union([z.literal(""), z.iso.date("Pick an end date.")]).default(""),
  walkIn: checkbox,
});

/** Desk rows → lines. item: a service id or "b:<bundle id>"; staff: "any", "same" (as the row above) or an id. */
async function deskLines(db: Db, tenantId: string, form: FormData): Promise<LineRequest[] | string> {
  const lines: LineRequest[] = [];
  for (let i = 0; i < 4; i++) {
    const item = String(form.get(`item_${i}`) ?? ""), staff = String(form.get(`staff_${i}`) ?? "any");
    if (!item) continue;
    if (staff !== "any" && staff !== "same" && !isUuid(staff)) return "Pick a staff member.";
    const same = staff === "same" && lines.length > 0;
    const staffId = isUuid(staff) ? staff : null;
    if (item.startsWith("b:")) {
      if (!isUuid(item.slice(2))) return "Pick a service.";
      const { rows } = await db.query<{ service_id: string; price: string; base: string }>(
        `select bs.service_id, b.price, v.price base from bundles b join bundle_services bs on bs.bundle_id = b.id
           join services v on v.id = bs.service_id where b.tenant_id = $1 and b.id = $2 order by bs.position`, [tenantId, item.slice(2)]);
      if (!rows.length) return "Unknown package.";
      const shares = splitPrice(Number(rows[0].price), rows.map((r) => Number(r.base)));
      const sameAs = same ? lines.length - 1 : undefined;
      rows.forEach((r, k) => lines.push({ serviceId: r.service_id, staffId: same ? null : staffId, sameAs, price: shares[k].toFixed(2) }));
    } else {
      if (!isUuid(item)) return "Pick a service.";
      lines.push({ serviceId: item, staffId: same ? null : staffId, sameAs: same ? lines.length - 1 : undefined });
    }
  }
  return lines.length ? lines : "Pick a service.";
}

/** 1.22: the visit's dates: one, or every N weeks for a count or until a date, at most 52. */
function occurrences(m: z.infer<typeof manual>): string[] | string {
  if (!m.repeatWeeks) return [m.date];
  if (!m.repeatCount && !m.repeatUntil) return "Say how many times it repeats, or until when.";
  if (m.repeatUntil && m.repeatUntil < m.date) return "The repeat end date is before the first visit.";
  const out = [m.date];
  while (out.length < (m.repeatCount || 52)) {
    const next = addDays(out.at(-1)!, 7 * m.repeatWeeks);
    if (m.repeatUntil && next > m.repeatUntil) break;
    out.push(next);
  }
  return out;
}

/**
 * FR-39, 1.21-1.23: a walk-in or phone booking of one or more services, once or repeating. Staff "any" picks the free
 * stylist with the fewest bookings that day (rankStaff). Not free → refused unless "Book anyway"; the DB still refuses a
 * real overlap. A series books every date that's free and lists the ones that aren't.
 */
export async function createManualBooking(_: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requireFeaturePermission("bookings", "bookings:create");
  const input = manual.safeParse(Object.fromEntries(form));
  if (!input.success) return { error: firstIssue(input.error) };
  const m = input.data;
  if (!m.customerId && !m.name) return { error: "Enter the customer’s name." };
  const phone = m.phone ? toE164(m.phone, (m.phoneCountry || undefined) as CountryCode | undefined) : null;
  if (m.phone && !phone) return { error: "Enter a valid phone number: pick its country, or start it with + and the country code." };
  const dates = occurrences(m);
  if (typeof dates === "string") return { error: dates };
  const seriesId = dates.length > 1 ? randomUUID() : null;
  const tokens = dates.map(() => newManageToken());

  try {
    const result = await withUser(user.id, async (c) => {
      const lines = await deskLines(c, tenant.id, form);
      if (typeof lines === "string") return { error: lines };
      const t = await rules(c, tenant.id);
      const customerId = m.customerId
        ? (await c.query("select id from customers where tenant_id = $1 and id = $2 and anonymised_at is null", [tenant.id, m.customerId])).rows[0]?.id
        : await findOrCreateCustomer(c, tenant.id, { name: m.name, email: m.email, phone });
      if (!customerId) return { error: "Unknown customer." };
      const made: { id: string; date: string }[] = [], clashes: string[] = [];
      for (const [k, date] of dates.entries()) {
        const start = localToUtc(date, toMin(m.time), tenant.timezone);
        const a = await loadAvailability(c, t, lines, date);
        if (!a) return { error: "Unknown service." };
        let plans = plansAt(deskRules(a.input), start);
        if (!plans.length && m.override) plans = [forcedPlan(a.input, start)].filter((p) => p !== null);
        if (!plans.length) { clashes.push(date); continue; }
        await c.query("savepoint visit");
        const b = await insertAppointment(c, { tenantId: tenant.id, customerId, source: "manual", note: m.note, tokenHash: tokens[k].hash, seriesId }, lines, plans, a.priceOf);
        if (b) {
          if (m.walkIn && k === 0) {
            await c.query(
              "update bookings set status = 'arrived' where tenant_id = $1 and appointment_id = (select appointment_id from bookings where tenant_id = $1 and id = $2)",
              [tenant.id, b.id],
            );
          }
          await c.query("release savepoint visit");
          made.push({ id: b.id, date });
        }
        else { await c.query("rollback to savepoint visit"); clashes.push(date); }
      }
      if (!made.length) return { error: dates.length > 1 ? `None of the ${dates.length} dates are free. ${NOT_FREE}` : NOT_FREE };
      const { rows: [cust] } = await c.query("select email from customers where id = $1", [customerId]);
      return { made, clashes, email: cust.email as string | null };
    });
    if ("error" in result) return result;
    const first = result.made[0];
    const token = tokens[dates.indexOf(first.date)].token;
    // ponytail: a series emails its first visit only; each later one gets its own link in the 24 h reminder.
    if (result.email) after(() => notify(pool, tenant.id, first.id, "created_manual", token));
    if (result.clashes.length) {
      refresh();
      return { ok: `Booked ${result.made.length} of ${dates.length} visits. Not free, so not booked: ${result.clashes.map(formatDate).join("; ")}.` };
    }
    redirect(`/app/calendar?date=${first.date}&booking=${first.id}`);
  } catch (e) {
    if (conflict(e)) return OVERLAP;
    return planLimit(e); // 1.06 bookings a month; rethrows anything else (the redirect too)
  }
}

// ============ 1.24 blocked time ============

const blockSchema = z.object({
  staffId: z.union([z.literal(""), z.uuid()]).transform((v) => v || null),
  date: z.iso.date("Pick a date."),
  from: hhmm,
  to: hhmm,
  reason: z.enum(["break", "meeting", "other"]),
  note: optional(200),
});

export async function addBlock(_: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requireFeaturePermission("bookings", "bookings:update");
  const input = blockSchema.safeParse(Object.fromEntries(form));
  if (!input.success) return { error: firstIssue(input.error) };
  const b = input.data;
  if (b.to <= b.from) return { error: "The end time must be after the start time." };
  await withUser(user.id, (c) => c.query(
    "insert into blocks (tenant_id, staff_id, start_at, end_at, reason, note) values ($1, $2, $3, $4, $5, $6)",
    [tenant.id, b.staffId, localToUtc(b.date, toMin(b.from), tenant.timezone), localToUtc(b.date, toMin(b.to), tenant.timezone), b.reason, b.note]));
  refresh();
  return { ok: "Time blocked." };
}

export async function deleteBlock(id: string) {
  const { user, tenant } = await requireFeaturePermission("bookings", "bookings:update");
  if (!isUuid(id)) return;
  await withUser(user.id, (c) => c.query("delete from blocks where tenant_id = $1 and id = $2", [tenant.id, id]));
  refresh();
}
