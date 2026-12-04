// Server-side booking pieces shared by the public pages, /app and cron: the availability loader,
// customer matching, the insert with "any staff" retries, manage tokens and notification emails.
import { randomBytes, timingSafeEqual } from "node:crypto";
import { sha256 } from "@/lib/auth/server";
import { addDays, getSlots, rankStaff, type AvailabilityInput, type Range } from "@/lib/availability";
import type { Db } from "@/lib/db";
import * as mail from "@/lib/email";

export type Rules = {
  id: string; timezone: string;
  slot_interval_min: number; min_notice_min: number; max_advance_days: number; buffer_min: number;
};

export type Service = { id: string; name: string; duration_min: number; price: string; price_from: boolean; is_active: boolean };

/**
 * Everything getSlots needs for one salon-local date, one query per table, bookings for the day ±1 (zone edges).
 * staffId null = "any": every active staff member assigned to the service.
 */
export async function loadAvailability(db: Db, t: Rules, serviceId: string, staffId: string | null, date: string, excludeBookingId: string | null = null) {
  const q = <R>(sql: string, args: unknown[]) => db.query(sql, args).then((r) => r.rows as R[]);
  const [[service], staff] = await Promise.all([
    q<Service>("select id, name, duration_min, price, price_from, is_active from services where tenant_id = $1 and id = $2", [t.id, serviceId]),
    q<{ id: string }>(
      `select s.id from staff s join staff_services ss on ss.tenant_id = s.tenant_id and ss.staff_id = s.id
        where s.tenant_id = $1 and ss.service_id = $2 and s.is_active and ($3::uuid is null or s.id = $3)
        order by s.sort_order, s.name, s.id`,
      [t.id, serviceId, staffId],
    ),
  ]);
  if (!service) return null;
  const staffIds = staff.map((s) => s.id);
  const from = `${addDays(date, -1)}T00:00:00Z`, to = `${addDays(date, 2)}T00:00:00Z`;
  const busy = `select staff_id "staffId", start_at start, end_at "end" from %s
                 where tenant_id = $1 and staff_id = any($2) and start_at < $4 and end_at > $3`;
  const [businessHours, staffHours, timeOff, bookings, closures] = await Promise.all([
    q<Range>(`select weekday, to_char(open_time, 'HH24:MI') start, to_char(close_time, 'HH24:MI') "end" from business_hours where tenant_id = $1`, [t.id]),
    q<Range & { staffId: string }>(
      `select staff_id "staffId", weekday, to_char(start_time, 'HH24:MI') start, to_char(end_time, 'HH24:MI') "end"
         from staff_hours where tenant_id = $1 and staff_id = any($2)`, [t.id, staffIds]),
    q<AvailabilityInput["timeOff"][number]>(busy.replace("%s", "staff_time_off"), [t.id, staffIds, from, to]),
    q<AvailabilityInput["bookings"][number]>(
      busy.replace("%s", "bookings") + " and status not in ('cancelled','no_show') and id is distinct from $5",
      [t.id, staffIds, from, to, excludeBookingId]),
    q<{ date: string }>("select date::text date from closures where tenant_id = $1 and date = $2", [t.id, date]),
  ]);
  // Staff with no hours saved work the salon's opening hours (the staff page shows those as their default).
  const withHours = new Set(staffHours.map((h) => h.staffId));
  for (const id of staffIds) if (!withHours.has(id)) staffHours.push(...businessHours.map((h) => ({ ...h, staffId: id })));

  const input: AvailabilityInput = {
    timezone: t.timezone, slotIntervalMin: t.slot_interval_min, minNoticeMin: t.min_notice_min,
    maxAdvanceDays: t.max_advance_days, bufferMin: t.buffer_min, durationMin: service.duration_min,
    staffIds, businessHours, staffHours, timeOff, bookings, closures: closures.map((c) => c.date), date, now: new Date(),
  };
  return { service, input };
}

/** Staff who can take `start` (UTC), best first ("any": fewest bookings that day). [] = not available. */
export function candidatesAt(input: AvailabilityInput, start: Date) {
  const slot = getSlots(input).find((s) => +s.start === +start);
  return slot ? rankStaff(slot.staffIds, input.bookings, input.date, input.timezone) : [];
}

/**
 * FR-44: email first, then E.164 phone; otherwise a new customer.
 * matchPhone false (public booking): email only. Anyone can type someone else's phone, and a phone match would show
 * that customer's email on the confirmation page and send them the emails.
 */
export async function findOrCreateCustomer(
  db: Db, tenantId: string, c: { name: string; email: string | null; phone: string | null }, matchPhone = true,
) {
  const find = () =>
    db.query(
      `select id from customers where tenant_id = $1 and anonymised_at is null and (lower(email) = lower($2) or ($4 and phone = $3))
        order by (lower(email) = lower($2)) is true desc limit 1`,
      [tenantId, c.email, c.phone, matchPhone],
    ).then((r) => r.rows[0]?.id as string | undefined);
  const insert = (phone: string | null) =>
    db.query("insert into customers (tenant_id, name, email, phone) values ($1, $2, $3, $4) on conflict do nothing returning id",
      [tenantId, c.name, c.email, phone]).then((r) => r.rows[0]?.id as string | undefined);
  if (c.email || (matchPhone && c.phone)) {
    const id = await find();
    if (id) return id;
  }
  // Conflict = a parallel booking just created them (find), or the phone belongs to another customer.
  // ponytail: then the new customer is saved without a phone; the owner still has their email.
  return (await insert(c.phone)) ?? (await find()) ?? (await insert(null)) ?? (await find())!;
}

export const newManageToken = () => {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: sha256(token) };
};

/**
 * Inserts the appointment and its one service line with the first candidate staff member who is still free. A parallel
 * booking that took the slot fails with 23P01 (exclusion constraint); then the next candidate is tried.
 * null = nobody left: the caller rolls back, which removes the appointment too.
 */
export async function insertBooking(
  db: Db,
  b: { tenantId: string; customerId: string; serviceId: string; start: Date; durationMin: number; price: string; source: "online" | "manual"; note: string | null; tokenHash: string },
  candidates: string[],
) {
  const { rows: [a] } = await db.query(
    `insert into appointments (tenant_id, customer_id, source, customer_note, manage_token_hash) values ($1, $2, $3, $4, $5) returning id`,
    [b.tenantId, b.customerId, b.source, b.note, b.tokenHash],
  );
  for (const staffId of candidates) {
    await db.query("savepoint pick_staff");
    try {
      const { rows } = await db.query(
        `insert into bookings (tenant_id, appointment_id, customer_id, staff_id, service_id, start_at, end_at, price)
         values ($1, $2, $3, $4, $5, $6, $6::timestamptz + make_interval(mins => $7), $8) returning id`,
        [b.tenantId, a.id, b.customerId, staffId, b.serviceId, b.start, b.durationMin, b.price],
      );
      await db.query("release savepoint pick_staff");
      return { id: rows[0].id as string, staffId };
    } catch (e) {
      await db.query("rollback to savepoint pick_staff");
      if ((e as { code?: string }).code !== "23P01") throw e;
    }
  }
  return null;
}

export const SLOT_TAKEN = "This slot was just taken — please pick another.";

/** One booking with everything the emails and the manage page show. */
export async function bookingDetails(db: Db, tenantId: string, id: string) {
  const { rows } = await db.query(
    `select b.id, b.start_at, b.end_at, b.status, b.price, a.customer_note, a.manage_token_hash, b.appointment_id, b.staff_id, b.service_id,
            v.name service_name, v.price_from, v.duration_min, s.name staff_name,
            c.name customer_name, c.email customer_email, c.phone customer_phone,
            json_build_object('id', t.id, 'slug', t.slug, 'name', t.name, 'email', t.email, 'phone', t.phone, 'address', t.address,
                              'timezone', t.timezone, 'currency', t.currency) tenant
       from bookings b
       join appointments a on a.tenant_id = b.tenant_id and a.id = b.appointment_id
       join services v on v.tenant_id = b.tenant_id and v.id = b.service_id
       join staff s on s.tenant_id = b.tenant_id and s.id = b.staff_id
       join customers c on c.tenant_id = b.tenant_id and c.id = b.customer_id
       join tenants t on t.id = b.tenant_id
      where b.tenant_id = $1 and b.id = $2`,
    [tenantId, id],
  );
  return rows[0] as (mail.BookingDetails & { manage_token_hash: string | null; appointment_id: string; staff_id: string; service_id: string; duration_min: number }) | undefined;
}

/** Constant-time check of a manage-link token against the stored hash. */
export function tokenMatches(token: string | undefined, hash: string | null) {
  if (!token || !hash) return false;
  const a = Buffer.from(sha256(token)), b = Buffer.from(hash);
  return a.length === b.length && timingSafeEqual(a, b);
}

export type Event = "created" | "created_manual" | "cancelled_by_customer" | "cancelled_by_salon" | "rescheduled_by_customer" | "rescheduled_by_salon";

/** Emails for a booking event. Call inside after() with `pool`: the booking is committed, a failed email only gets logged. */
export async function notify(db: Db, tenantId: string, bookingId: string, event: Event, token?: string) {
  const b = await bookingDetails(db, tenantId, bookingId);
  if (!b) return;
  const salon = b.tenant;
  const out: Parameters<typeof mail.send>[3][] = {
    created: [mail.confirmation(b, token!), mail.ownerAlert(b, "New booking")],
    created_manual: [mail.confirmation(b, token!)],
    cancelled_by_customer: [mail.cancelled(b), mail.ownerAlert(b, "Booking cancelled")],
    cancelled_by_salon: [mail.cancelled(b)],
    rescheduled_by_customer: [mail.rescheduled(b, token!), mail.ownerAlert(b, "Booking moved")],
    rescheduled_by_salon: [mail.rescheduled(b, token!)],
  }[event];
  await Promise.all(out.map((m) => mail.send(db, "email", salon, m)));
}
