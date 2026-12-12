// Server-side booking pieces shared by the public pages, /app and cron: the availability loader,
// customer matching, the insert with "any staff" retries, manage tokens and notification emails.
import { randomBytes, timingSafeEqual } from "node:crypto";
import { sha256 } from "@/lib/auth/server";
import { addDays, durationOf, splitPrice, type AvailabilityInput, type Busy, type Line, type Plan, type Range } from "@/lib/availability";
import type { Db } from "@/lib/db";
import { resolveFeatures } from "@/lib/features";
import * as mail from "@/lib/email";

export type Rules = {
  id: string; timezone: string;
  slot_interval_min: number; min_notice_min: number; max_advance_days: number; buffer_min: number;
};

export type Service = {
  id: string; name: string; duration_min: number; price: string; price_from: boolean; is_active: boolean; is_addon: boolean; buffer_min: number;
};

/** One line of a visit, as asked for. staffId null = any. sameAs: an add-on, done by line sameAs's staff. price: a bundle's share. */
export type LineRequest = { serviceId: string; staffId: string | null; sameAs?: number; price?: string };

/**
 * Everything getSlots needs for one salon-local date and visit, one query per table, busy times for the day ±1 (zone edges).
 * exclude: booking ids being moved (they don't block themselves). until: load through this date too, so getSlots can be
 * run for each day from `date` to `until` with `{ ...input, date: day }` (the booking calendar's free days).
 */
export async function loadAvailability(db: Db, t: Rules, req: LineRequest[], date: string, exclude: string[] = [], until = date) {
  const q = <R>(sql: string, args: unknown[]) => db.query(sql, args).then((r) => r.rows as R[]);
  const ids = [...new Set(req.map((l) => l.serviceId))];
  const [services, assigned, active, levels, needs] = await Promise.all([
    q<Service>(
      `select id, name, duration_min, price, price_from, is_active, is_addon, coalesce(buffer_min, $3) buffer_min
         from services where tenant_id = $1 and id = any($2)`, [t.id, ids, t.buffer_min]),
    q<{ service_id: string; id: string }>(
      `select ss.service_id, s.id from staff s join staff_services ss on ss.tenant_id = s.tenant_id and ss.staff_id = s.id
        where s.tenant_id = $1 and ss.service_id = any($2) and s.is_active order by s.sort_order, s.name, s.id`, [t.id, ids]),
    q<{ id: string; level_id: string | null }>("select id, level_id from staff where tenant_id = $1 and is_active order by sort_order, name, id", [t.id]),
    q<{ service_id: string; level_id: string; price: string; duration_min: number | null }>(
      "select service_id, level_id, price, duration_min from service_level_prices where tenant_id = $1 and service_id = any($2)", [t.id, ids]),
    q<{ service_id: string; id: string; quantity: number }>(
      `select sr.service_id, r.id, r.quantity from service_resources sr join resources r on r.tenant_id = sr.tenant_id and r.id = sr.resource_id
        where sr.tenant_id = $1 and sr.service_id = any($2)`, [t.id, ids]),
  ]);
  const byId = new Map(services.map((s) => [s.id, s]));
  if (req.some((l) => !byId.has(l.serviceId))) return null;
  const levelOf = new Map(active.map((s) => [s.id, s.level_id]));
  const levelRow = (serviceId: string, staffId: string) => levels.find((l) => l.service_id === serviceId && l.level_id === levelOf.get(staffId));

  const lineStaff = req.map((l) => {
    // An add-on goes to whoever does its main line, whether or not they're assigned to the add-on itself.
    const pool = l.sameAs !== undefined && byId.get(l.serviceId)!.is_addon
      ? active.map((s) => s.id)
      : assigned.filter((a) => a.service_id === l.serviceId).map((a) => a.id);
    return pool.filter((id) => !l.staffId || id === l.staffId);
  });
  const staffIds = [...new Set(lineStaff.flat())];
  const resourceIds = [...new Set(needs.map((n) => n.id))];
  const from = `${addDays(date, -1)}T00:00:00Z`, to = `${addDays(until, 2)}T00:00:00Z`;
  const [businessHours, staffHours, timeOff, blocks, bookings, held, closures] = await Promise.all([
    q<Range>(`select weekday, to_char(open_time, 'HH24:MI') start, to_char(close_time, 'HH24:MI') "end" from business_hours where tenant_id = $1`, [t.id]),
    q<Range & { staffId: string }>(
      `select staff_id "staffId", weekday, to_char(start_time, 'HH24:MI') start, to_char(end_time, 'HH24:MI') "end"
         from staff_hours where tenant_id = $1 and staff_id = any($2)`, [t.id, staffIds]),
    q<Busy>(`select staff_id "staffId", start_at start, end_at "end" from staff_time_off
              where tenant_id = $1 and staff_id = any($2) and status = 'approved' and start_at < $4 and end_at > $3`, [t.id, staffIds, from, to]),
    q<Busy & { staffId: string | null }>(
      `select staff_id "staffId", start_at start, end_at "end" from blocks
        where tenant_id = $1 and (staff_id is null or staff_id = any($2)) and start_at < $4 and end_at > $3`, [t.id, staffIds, from, to]),
    q<Busy>(
      `select b.staff_id "staffId", b.start_at start, b.end_at "end", coalesce(v.buffer_min, $6) "bufferMin"
         from bookings b join services v on v.tenant_id = b.tenant_id and v.id = b.service_id
        where b.tenant_id = $1 and b.staff_id = any($2) and b.start_at < $4 and b.end_at > $3
          and b.status not in ('cancelled','no_show') and b.id <> all($5::uuid[])`, [t.id, staffIds, from, to, exclude, t.buffer_min]),
    q<{ resource_id: string; unit: number; start: Date; end: Date }>(
      `select resource_id, unit, start_at start, end_at "end" from booking_resources
        where tenant_id = $1 and resource_id = any($2) and start_at < $4 and end_at > $3 and booking_id <> all($5::uuid[])`,
      [t.id, resourceIds, from, to, exclude]),
    q<{ date: string }>("select date::text date from closures where tenant_id = $1 and date between $2 and $3", [t.id, date, until]),
  ]);
  // Staff with no hours saved work the salon's opening hours (the staff page shows those as their default).
  const withHours = new Set(staffHours.map((h) => h.staffId));
  for (const id of staffIds) if (!withHours.has(id)) staffHours.push(...businessHours.map((h) => ({ ...h, staffId: id })));
  // A whole-salon block (staff_id null) blocks everyone.
  for (const b of blocks) timeOff.push(...(b.staffId ? [b as Busy] : staffIds.map((staffId) => ({ ...b, staffId }))));

  const lines: Line[] = req.map((l, i) => {
    const s = byId.get(l.serviceId)!;
    const durations: Record<string, number> = {};
    for (const id of lineStaff[i]) {
      const d = levelRow(s.id, id)?.duration_min;
      if (d) durations[id] = d;
    }
    const resources = needs.filter((n) => n.service_id === s.id)
      .map((n) => ({ units: n.quantity, busy: held.filter((h) => h.resource_id === n.id) }));
    return { staffIds: lineStaff[i], durationMin: s.duration_min, durations, bufferMin: s.buffer_min, sameAs: l.sameAs, resources };
  });
  const input: AvailabilityInput = {
    timezone: t.timezone, slotIntervalMin: t.slot_interval_min, minNoticeMin: t.min_notice_min, maxAdvanceDays: t.max_advance_days,
    lines, businessHours, staffHours, timeOff, bookings, closures: closures.map((c) => c.date), date, now: new Date(),
  };
  /** The line's price with this staff member: the bundle share, else their level's price, else the service's. */
  const priceOf = (i: number, staffId: string) => req[i].price ?? levelRow(req[i].serviceId, staffId)?.price ?? byId.get(req[i].serviceId)!.price;
  return { services: req.map((l) => byId.get(l.serviceId)!), input, priceOf };
}

/** Desk rules: no minimum notice, no booking horizon, any minute (walk-ins and odd times are fine). */
export const deskRules = (input: AvailabilityInput): AvailabilityInput =>
  ({ ...input, slotIntervalMin: 1, minNoticeMin: 0, maxAdvanceDays: 100_000, now: new Date(0) });

/** "Book anyway": the lines back to back from `start` with the staff asked for (else the first who can), free or not. */
export function forcedPlan(input: AvailabilityInput, start: Date): Plan | null {
  const plan: Plan = [];
  let t = +start;
  for (const line of input.lines) {
    const staffId = line.sameAs !== undefined ? plan[line.sameAs]?.staffId : line.staffIds[0];
    if (!staffId) return null;
    const end = t + durationOf(line, staffId) * 60_000;
    plan.push({ staffId, start: new Date(t), end: new Date(end) });
    t = end;
  }
  return plan;
}

export type VisitRequest = { services: string[]; addons: string[]; bundle: string | null; staff: string[] };
type Main = { service: Service; staff: string | null; addons: Service[]; options: Service[] };

/**
 * The public flow's choice → lines: each main service (or each of a bundle's services) with its picked add-ons straight after it.
 * staff[k] is main k's staff member ("any" or an id). null = something isn't bookable any more.
 */
export async function resolveVisit(db: Db, tenantId: string, v: VisitRequest) {
  const q = <R>(sql: string, args: unknown[]) => db.query(sql, args).then((r) => r.rows as R[]);
  const [bundle] = v.bundle
    ? await q<{ id: string; name: string; price: string; description: string | null; services: string[] }>(
        `select b.id, b.name, b.price, b.description, array(select service_id from bundle_services bs where bs.bundle_id = b.id order by position) services
           from bundles b where b.tenant_id = $1 and b.id = $2 and b.is_active`, [tenantId, v.bundle])
    : [];
  if (v.bundle && !bundle?.services.length) return null;
  const mainIds = bundle ? bundle.services : v.services;
  if (!mainIds.length || mainIds.length > 6) return null;
  const [services, links] = await Promise.all([
    q<Service>(
      `select id, name, duration_min, price, price_from, is_active, is_addon, 0 buffer_min from services
        where tenant_id = $1 and is_active and (id = any($2) or id in (select addon_id from service_addons where tenant_id = $1 and service_id = any($2)))`,
      [tenantId, mainIds]),
    q<{ service_id: string; addon_id: string }>("select service_id, addon_id from service_addons where tenant_id = $1 and service_id = any($2)", [tenantId, mainIds]),
  ]);
  const byId = new Map(services.map((s) => [s.id, s]));
  if (mainIds.some((id) => !byId.has(id) || (!bundle && byId.get(id)!.is_addon))) return null;

  const taken = new Set<string>();
  const mains: Main[] = mainIds.map((id, k) => {
    const options = links.filter((l) => l.service_id === id).map((l) => byId.get(l.addon_id)).filter((s): s is Service => !!s?.is_addon);
    const addons = options.filter((o) => v.addons.includes(o.id) && !taken.has(o.id));
    addons.forEach((a) => taken.add(a.id));
    const staff = v.staff[k];
    return { service: byId.get(id)!, staff: staff && staff !== "any" ? staff : null, addons, options };
  });
  const shares = bundle ? splitPrice(Number(bundle.price), mains.map((m) => Number(m.service.price))) : null;
  const lines: LineRequest[] = [];
  mains.forEach((m, k) => {
    const main = lines.length;
    lines.push({ serviceId: m.service.id, staffId: m.staff, price: shares?.[k].toFixed(2) });
    for (const a of m.addons) lines.push({ serviceId: a.id, staffId: null, sameAs: main });
  });
  return { bundle: bundle ?? null, mains, lines };
}

/**
 * FR-44: email first, then E.164 phone + same name (family members can share a phone); otherwise a new customer.
 * matchPhone false (public booking): email only. Anyone can type someone else's phone, and a phone match would show
 * that customer's email on the confirmation page and send them the emails.
 */
export async function findOrCreateCustomer(
  db: Db, tenantId: string, c: { name: string; email: string | null; phone: string | null }, matchPhone = true,
) {
  const find = () =>
    db.query(
      `select id from customers
        where tenant_id = $1 and anonymised_at is null
          and (lower(email) = lower($2) or ($4 and phone = $3 and lower(trim(name)) = lower(trim($5))))
        order by (lower(email) = lower($2)) is true desc limit 1`,
      [tenantId, c.email, c.phone, matchPhone, c.name],
    ).then((r) => r.rows[0]?.id as string | undefined);
  const insert = () =>
    db.query("insert into customers (tenant_id, name, email, phone) values ($1, $2, $3, $4) on conflict do nothing returning id",
      [tenantId, c.name, c.email, c.phone]).then((r) => r.rows[0]?.id as string | undefined);
  if (c.email || (matchPhone && c.phone)) {
    const id = await find();
    if (id) {
      // Backfill missing contact details on an existing customer; ignore unique conflicts (another customer owns the email) or RLS restrictions.
      const backfill = async (column: "phone" | "email", value: string) => {
        const sp = `backfill_${column}`;
        await db.query(`savepoint ${sp}`);
        try {
          await db.query(
            `update customers set ${column} = $3 where tenant_id = $1 and id = $2 and ${column} is null`,
            [tenantId, id, value],
          );
          await db.query(`release savepoint ${sp}`);
        } catch (e) {
          await db.query(`rollback to savepoint ${sp}`);
          const code = (e as { code?: string }).code;
          if (code !== "23505" && code !== "42501") throw e;
        }
      };
      if (c.phone) await backfill("phone", c.phone);
      if (c.email && matchPhone) await backfill("email", c.email);
      return id;
    }
  }
  // Conflict = a parallel booking just created the same email (find). Phone is non-unique (shared by family members).
  return (await insert()) ?? (await find())!;
}

export const newManageToken = () => {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: sha256(token) };
};

/**
 * Inserts the appointment and its lines with the first plan whose staff and resources are still free. A parallel booking
 * that took any of it fails with 23P01 (exclusion constraint); then the next plan is tried.
 * null = no plan left: the caller rolls back, which removes the appointment too.
 */
export async function insertAppointment(
  db: Db,
  a: { tenantId: string; customerId: string; source: "online" | "manual"; note: string | null; tokenHash: string; seriesId?: string | null },
  req: LineRequest[],
  plans: Plan[],
  priceOf: (i: number, staffId: string) => string,
) {
  const { rows: [appt] } = await db.query(
    `insert into appointments (tenant_id, customer_id, source, customer_note, manage_token_hash, series_id) values ($1, $2, $3, $4, $5, $6) returning id`,
    [a.tenantId, a.customerId, a.source, a.note, a.tokenHash, a.seriesId ?? null],
  );
  for (const plan of plans) {
    await db.query("savepoint pick_plan");
    try {
      const ids: string[] = [];
      for (const [i, l] of plan.entries()) {
        const { rows } = await db.query(
          `insert into bookings (tenant_id, appointment_id, customer_id, staff_id, service_id, start_at, end_at, price)
           values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
          [a.tenantId, appt.id, a.customerId, l.staffId, req[i].serviceId, l.start, l.end, priceOf(i, l.staffId)],
        );
        ids.push(rows[0].id);
      }
      await db.query("release savepoint pick_plan");
      return { id: ids[0], ids, appointmentId: appt.id as string, plan };
    } catch (e) {
      await db.query("rollback to savepoint pick_plan");
      if ((e as { code?: string }).code !== "23P01") throw e;
    }
  }
  return null;
}

/**
 * Moves a visit's lines to the plan's times and staff. Exclusion rules are checked row by row, so lines are written in
 * the direction of travel: a line never lands on a sibling that hasn't moved yet.
 */
export async function moveLines(db: Db, tenantId: string, lines: { id: string; start_at: string | Date }[], plan: Plan) {
  const order = [...lines.keys()];
  if (+plan[0].start > +new Date(lines[0].start_at)) order.reverse();
  for (const i of order) {
    await db.query("update bookings set start_at = $3, end_at = $4, staff_id = $5 where tenant_id = $1 and id = $2",
      [tenantId, lines[i].id, plan[i].start, plan[i].end, plan[i].staffId]);
  }
}

/** A visit's lines pinned to who does them now, for moving it: add-ons stay with the line before them. */
export const pinnedLines = (lines: { service_id: string; staff_id: string; is_addon: boolean }[]): LineRequest[] =>
  lines.map((l, i) => ({ serviceId: l.service_id, staffId: l.staff_id, sameAs: l.is_addon && lines[i - 1]?.staff_id === l.staff_id ? i - 1 : undefined }));

export const SLOT_TAKEN = "This slot was just taken - please pick another.";

/**
 * One booking with everything the emails and the manage page show, for its whole visit: every line's service and staff,
 * the visit's start, end and total. id, status, staff_id and service_id are the booking's own.
 */
export async function bookingDetails(db: Db, tenantId: string, id: string) {
  const { rows } = await db.query(
    `select b.id, b.status, b.appointment_id, b.staff_id, b.service_id, a.customer_note, a.manage_token_hash, a.series_id,
            l.start_at, l.end_at, l.price, l.service_name, l.price_from, l.staff_name, l.lines,
            extract(epoch from l.end_at - l.start_at)::int / 60 duration_min,
            c.name customer_name, c.email customer_email, c.phone customer_phone,
            json_build_object('id', t.id, 'slug', t.slug, 'name', t.name, 'email', t.email, 'phone', t.phone, 'address', t.address,
                              'timezone', t.timezone, 'currency', t.currency) tenant
       from bookings b
       join appointments a on a.tenant_id = b.tenant_id and a.id = b.appointment_id
       join customers c on c.tenant_id = b.tenant_id and c.id = b.customer_id
       join tenants t on t.id = b.tenant_id
       cross join lateral (
         select min(x.start_at) start_at, max(x.end_at) end_at, sum(x.price) price, bool_or(v.price_from) price_from,
                string_agg(v.name, ' + ' order by x.start_at) service_name,
                string_agg(distinct s.name, ' & ') staff_name,
                json_agg(json_build_object('id', x.id, 'service_id', x.service_id, 'staff_id', x.staff_id, 'is_addon', v.is_addon,
                                           'start_at', x.start_at, 'end_at', x.end_at)
                         order by x.start_at) lines
           from bookings x
           join services v on v.tenant_id = x.tenant_id and v.id = x.service_id
           join staff s on s.tenant_id = x.tenant_id and s.id = x.staff_id
          where x.tenant_id = b.tenant_id and x.appointment_id = b.appointment_id
            and (x.status not in ('cancelled','no_show') or x.status = b.status)) l
      where b.tenant_id = $1 and b.id = $2`,
    [tenantId, id],
  );
  return rows[0] as (mail.BookingDetails & {
    manage_token_hash: string | null; appointment_id: string; series_id: string | null; staff_id: string; service_id: string; duration_min: number;
    lines: { id: string; service_id: string; staff_id: string; is_addon: boolean; start_at: string; end_at: string }[];
  }) | undefined;
}

/** Constant-time check of a manage-link token against the stored hash. */
export function tokenMatches(token: string | undefined, hash: string | null) {
  if (!token || !hash) return false;
  const a = Buffer.from(sha256(token)), b = Buffer.from(hash);
  return a.length === b.length && timingSafeEqual(a, b);
}

export type Event = "created" | "created_manual" | "cancelled_by_customer" | "cancelled_by_salon" | "rescheduled_by_customer" | "rescheduled_by_salon";

/** 1.69: the salon's own email wording, by event; a missing event uses the default in email.ts. */
export async function loadTemplates(db: Db, tenantId: string) {
  const { rows } = await db.query<mail.Template & { event: mail.TemplateEvent }>(
    "select event, subject, body from message_templates where tenant_id = $1 and channel = 'email'", [tenantId]);
  return Object.fromEntries(rows.map((r) => [r.event, r])) as Partial<Record<mail.TemplateEvent, mail.Template>>;
}

/**
 * Emails for a booking event. Call inside after() with `pool`: the booking is committed, a failed email only gets logged.
 * What the customer did also goes to the salon's address and (1.68) to each stylist on the visit with an email.
 */
export async function notify(db: Db, tenantId: string, bookingId: string, event: Event, token?: string) {
  const { rows: [feat] } = await db.query<{ flags: string[]; disabled_features: string[]; platform_disabled: string[] }>(
    `select t.flags, t.disabled_features, (select disabled_features from platform_settings) platform_disabled
       from tenants t where t.id = $1`,
    [tenantId],
  );
  if (feat && !resolveFeatures({ platformDisabled: feat.platform_disabled, tenantFlags: feat.flags, tenantDisabled: feat.disabled_features }).includes("email_notifications")) {
    return;
  }
  const b = await bookingDetails(db, tenantId, bookingId);
  if (!b) return;
  const salon = b.tenant;
  const tpl = await loadTemplates(db, tenantId);
  const alert = { created: "New booking", cancelled_by_customer: "Booking cancelled", rescheduled_by_customer: "Booking moved" } as const;
  const out: Parameters<typeof mail.send>[3][] = {
    created: [mail.confirmation(b, token!, tpl.confirmation)],
    created_manual: [mail.confirmation(b, token!, tpl.confirmation)],
    cancelled_by_customer: [mail.cancelled(b, tpl.cancelled)],
    cancelled_by_salon: [mail.cancelled(b, tpl.cancelled)],
    rescheduled_by_customer: [mail.rescheduled(b, token!, tpl.rescheduled)],
    rescheduled_by_salon: [mail.rescheduled(b, token!, tpl.rescheduled)],
  }[event];
  if (event in alert) {
    const owner = mail.ownerAlert(b, alert[event as keyof typeof alert]);
    const { rows } = await db.query<{ email: string }>(
      `select distinct lower(s.email) email from bookings x join staff s on s.tenant_id = x.tenant_id and s.id = x.staff_id
        where x.tenant_id = $1 and x.appointment_id = $2 and s.email is not null`, [tenantId, b.appointment_id]);
    out.push(owner, ...rows.filter((r) => r.email !== salon.email?.toLowerCase()).map((r) => ({ ...owner, template: "staff_alert", to: r.email })));
  }
  await Promise.all(out.map((m) => mail.send(db, "email", salon, m)));
}
