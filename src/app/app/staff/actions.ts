"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { after } from "next/server";
import type { FormState } from "@/components/action-form";
import { requireFeature, requireFeaturePermission } from "@/lib/auth/server";
import { toE164, type CountryCode } from "@/lib/country";
import { pool, withUser, type Db } from "@/lib/db";
import { send, timeOffDecision, timeOffRequest } from "@/lib/email";
import { formatPeriod, WEEK } from "@/lib/format";
import { fromCents, parseDiscount } from "@/lib/money";
import { planLimit } from "@/lib/plans";
import { dropPhoto, storePhoto } from "@/lib/storage";
import { checkbox, experienceYears, firstIssue, optional, optionalEmail } from "@/lib/validation";

const isUuid = (id: string) => z.uuid().safeParse(id).success;
const unknown = { error: "Unknown staff member." };
const name = z.string().trim().min(1, "Enter the staff member’s name.").max(100);

export async function addStaff(_: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requireFeaturePermission("staff", "staff:manage");
  const input = z.object({ name, email: optionalEmail }).safeParse(Object.fromEntries(form));
  if (!input.success) return { error: firstIssue(input.error) };
  let id: string;
  try {
    id = await withUser(user.id, async (c) => {
      const { rows } = await c.query(
        `insert into staff (tenant_id, name, email, sort_order)
         select $1, $2, $3, coalesce(max(sort_order) + 1, 0) from staff where tenant_id = $1 returning id`,
        [tenant.id, input.data.name, input.data.email],
      );
      return rows[0].id as string;
    });
  } catch (e) {
    return planLimit(e); // 1.06 active staff
  }
  redirect(`/app/staff/${id}`);
}

/** A staff member's photo, as a manager sets it (the member sets their own on Profile). Shown on the booking page. */
async function setStaffPhoto(id: string, url: string | null) {
  const { user, tenant } = await requireFeaturePermission("staff", "staff:manage");
  const old = await withUser(user.id, async (c) => (await c.query<{ photo_url: string | null }>(
    "update staff s set photo_url = $3 from staff o where s.tenant_id = $1 and s.id = $2 and o.tenant_id = s.tenant_id and o.id = s.id returning o.photo_url",
    [tenant.id, id, url])).rows[0]?.photo_url);
  await dropPhoto(old);
  refresh();
}

export async function saveStaffPhoto(id: string, _: FormState, form: FormData): Promise<FormState> {
  const { tenant } = await requireFeaturePermission("staff", "staff:manage");
  if (!isUuid(id)) return unknown;
  const stored = await storePhoto(tenant.id, form.get("image"));
  if ("error" in stored) return stored;
  await setStaffPhoto(id, stored.url);
  return { ok: "Photo updated." };
}

export async function removeStaffPhoto(id: string) {
  if (isUuid(id)) await setStaffPhoto(id, null);
}

const staffSchema = z.object({
  name,
  email: optionalEmail,
  phone: z.string().trim().max(30).default(""),
  phoneCountry: z.string().max(2).default(""),
  bio: optional(1000),
  experience: experienceYears,
  isActive: checkbox,
  levelId: z.union([z.literal(""), z.uuid()]).optional().transform((v) => v || null),
});

export async function saveStaff(id: string, _: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requireFeaturePermission("staff", "staff:manage");
  if (!isUuid(id)) return unknown;
  const input = staffSchema.safeParse(Object.fromEntries(form));
  if (!input.success) return { error: firstIssue(input.error) };
  const s = input.data;
  const phone = s.phone ? toE164(s.phone, (s.phoneCountry || undefined) as CountryCode | undefined) : null;
  if (s.phone && !phone) return { error: "Enter a valid phone number: pick its country, or start it with + and the country code." };
  try {
    await withUser(user.id, (c) =>
      c.query(
        "update staff set name = $3, email = $4, bio = $5, is_active = $6, level_id = $7, phone = $8, experience_years = $9 where tenant_id = $1 and id = $2",
        [tenant.id, id, s.name, s.email, s.bio, s.isActive, s.levelId, phone, s.experience],
      ),
    );
  } catch (e) {
    return planLimit(e); // 1.06: making someone active again
  }
  refresh();
  return { ok: "Saved." };
}

export async function deleteStaff(id: string): Promise<FormState> {
  const { user, tenant } = await requireFeaturePermission("staff", "staff:manage");
  if (!isUuid(id)) return unknown;
  try {
    // hours, services, time off and invites cascade; a linked login keeps its membership without staff_id
    await withUser(user.id, (c) => c.query("delete from staff where tenant_id = $1 and id = $2", [tenant.id, id]));
  } catch (e) {
    if ((e as { code?: string }).code === "23503") return { error: "This staff member has bookings. Untick “Active” to hide them instead." };
    throw e;
  }
  redirect("/app/staff");
}

/** Swap with the neighbour, then renumber 0..n (handles default-0 ties). */
export async function moveStaff(id: string, dir: "up" | "down") {
  const { user, tenant } = await requireFeaturePermission("staff", "staff:manage");
  if (!isUuid(id)) return;
  await withUser(user.id, async (c) => {
    const { rows } = await c.query("select id from staff where tenant_id = $1 order by sort_order, name, id", [tenant.id]);
    const ids: string[] = rows.map((r) => r.id);
    const i = ids.indexOf(id), j = dir === "up" ? i - 1 : i + 1;
    if (i < 0 || j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    await c.query(
      `update staff s set sort_order = o.n - 1 from unnest($2::uuid[]) with ordinality o(id, n)
        where s.tenant_id = $1 and s.id = o.id`,
      [tenant.id, ids],
    );
  });
  refresh();
}

export async function saveStaffServices(id: string, _: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requireFeaturePermission("staff", "staff:manage");
  if (!isUuid(id)) return unknown;
  const services = z.array(z.uuid()).safeParse(form.getAll("service"));
  if (!services.success) return { error: "Unknown service." };
  // The composite FKs reject a staff member or service from another salon.
  await withUser(user.id, async (c) => {
    await c.query("delete from staff_services where tenant_id = $1 and staff_id = $2", [tenant.id, id]);
    await c.query(
      "insert into staff_services (tenant_id, staff_id, service_id) select $1, $2, unnest($3::uuid[])",
      [tenant.id, id, services.data],
    );
  });
  refresh();
  return { ok: "Services saved." };
}

const hhmm = /^\d{2}:\d{2}$/;

/** Up to two ranges per working day (e.g. 09:00-13:00 and 14:00-18:00). */
export async function saveStaffHours(id: string, _: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requireFeaturePermission("staff", "staff:manage");
  if (!isUuid(id)) return unknown;
  const rows: [number, string, string][] = [];
  for (const [d, day] of WEEK) {
    if (!form.get(`works_${d}`)) continue;
    const ranges = [0, 1]
      .map((r) => [String(form.get(`from_${d}_${r}`) ?? ""), String(form.get(`to_${d}_${r}`) ?? "")])
      .filter(([a, b]) => a || b) // a fully blank range is unused
      .sort(([a], [b]) => a.localeCompare(b)); // "HH:MM" sorts as a string
    if (!ranges.length) return { error: `Enter ${day}’s hours, or untick ${day}.` };
    for (const [i, [start, end]] of ranges.entries()) {
      if (!hhmm.test(start) || !hhmm.test(end)) return { error: `${day}: enter both a start and an end time.` };
      if (end <= start) return { error: `${day}: the end time must be after the start time.` };
      if (i > 0 && start < ranges[i - 1][1]) return { error: `${day}: the two ranges overlap.` };
      rows.push([d, start, end]);
    }
  }
  await withUser(user.id, async (c) => {
    await c.query("delete from staff_hours where tenant_id = $1 and staff_id = $2", [tenant.id, id]);
    await c.query(
      `insert into staff_hours (tenant_id, staff_id, weekday, start_time, end_time)
       select $1, $2, * from unnest($3::int2[], $4::time[], $5::time[])`,
      [tenant.id, id, rows.map((r) => r[0]), rows.map((r) => r[1]), rows.map((r) => r[2])],
    );
  });
  refresh();
  return { ok: "Working hours saved." };
}

const timeOrBlank = z.string().regex(/^(\d{2}:\d{2})?$/, "Enter times as HH:MM.");
const timeOffSchema = z.object({
  fromDate: z.iso.date("Pick the first day."),
  fromTime: timeOrBlank,
  toDate: z.union([z.literal(""), z.iso.date("Pick the last day.")]),
  toTime: timeOrBlank,
  reason: optional(200),
});

/**
 * Entered in salon local time; Postgres turns it into UTC with the salon's zone (DST-aware). Returns the period in words,
 * or the reason it can't be saved. RLS decides who may save which status (011: requests are pending and your own).
 */
async function insertTimeOff(c: Db, tenantId: string, tz: string, staffId: string, status: "approved" | "pending", form: FormData) {
  const input = timeOffSchema.safeParse(Object.fromEntries(form));
  if (!input.success) return { error: firstIssue(input.error) };
  const t = input.data;
  // Blank times mean whole days: from the start of the first day to the end ("24:00") of the last.
  const start = `${t.fromDate} ${t.fromTime || "00:00"}`;
  const end = `${t.toDate || t.fromDate} ${t.toTime || "24:00"}`;
  if (end <= start) return { error: "The time off must end after it starts." };
  const { rows: [r] } = await c.query(
    `insert into staff_time_off (tenant_id, staff_id, start_at, end_at, reason, status)
     select $1, $2, $3::timestamp at time zone t.timezone, $4::timestamp at time zone t.timezone, $5, $6
       from tenants t where t.id = $1
     returning to_char(start_at at time zone $7, 'YYYY-MM-DD HH24:MI') s, to_char(end_at at time zone $7, 'YYYY-MM-DD HH24:MI') e`,
    [tenantId, staffId, start, end, t.reason, status, tz]);
  return { period: formatPeriod(r.s, r.e), reason: t.reason };
}

/** A manager enters time off: approved at once. */
export async function addTimeOff(id: string, _: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requireFeaturePermission("staff", "staff:manage");
  if (!isUuid(id)) return unknown;
  const r = await withUser(user.id, (c) => insertTimeOff(c, tenant.id, tenant.timezone, id, "approved", form));
  if ("error" in r) return r;
  refresh();
  return { ok: "Time off added." };
}

/** 1.56: a member asks for time off on their own staff profile. It blocks nothing until approved; the salon is emailed. */
export async function requestTimeOff(_: FormState, form: FormData): Promise<FormState> {
  const { user, tenant, staffId } = await requireFeature("staff");
  if (!staffId) return { error: "Your login isn’t linked to a staff profile." };
  const r = await withUser(user.id, async (c) => {
    const r = await insertTimeOff(c, tenant.id, tenant.timezone, staffId, "pending", form);
    if ("error" in r) return r;
    const { rows: [s] } = await c.query("select s.name, t.email from staff s join tenants t on t.id = s.tenant_id where s.tenant_id = $1 and s.id = $2", [tenant.id, staffId]);
    return { ...r, ...s };
  });
  if ("error" in r) return r;
  after(() => send(pool, "email", { id: tenant.id, name: tenant.name, email: r.email }, timeOffRequest(r.email, { id: staffId, name: r.name }, r.period, r.reason)));
  refresh();
  return { ok: "Requested. You’ll see here when it’s approved." };
}

/** Removes time off. Staff can withdraw their own request while it's pending (RLS); staff:manage removes any. */
export async function deleteTimeOff(id: string) {
  const { user, tenant } = await requireFeature("staff");
  if (!isUuid(id)) return;
  await withUser(user.id, (c) => c.query("delete from staff_time_off where tenant_id = $1 and id = $2", [tenant.id, id]));
  refresh();
}

export async function decideTimeOff(id: string, status: "approved" | "rejected") {
  const { user, tenant } = await requireFeaturePermission("staff", "staff:manage");
  if (!isUuid(id) || !["approved", "rejected"].includes(status)) return;
  const info = await withUser(user.id, async (c) => {
    const { rows: [r] } = await c.query<{ email: string | null; salon_email: string | null; reason: string | null; s: string; e: string }>(
      `update staff_time_off o set status = $3
         from staff s, tenants t
        where o.tenant_id = $1 and o.id = $2 and s.tenant_id = o.tenant_id and s.id = o.staff_id and t.id = o.tenant_id
        returning s.email, t.email salon_email, o.reason,
                  to_char(o.start_at at time zone $4, 'YYYY-MM-DD HH24:MI') s,
                  to_char(o.end_at at time zone $4, 'YYYY-MM-DD HH24:MI') e`,
      [tenant.id, id, status, tenant.timezone],
    );
    return r;
  });
  if (info?.email) {
    const period = formatPeriod(info.s, info.e);
    after(() => send(pool, "email", { id: tenant.id, name: tenant.name, email: info.salon_email }, timeOffDecision(info.email!, tenant.name, period, status, info.reason)));
  }
  refresh();
}

// ============ 1.57 commission ============

const target = z.string().regex(/^(default|(category|service|product):[0-9a-f-]{36})$/, "Pick what the rule is for.");

/** One rule per staff member and target, typed like a discount: "10%" of the price before tax, or "5" per item. */
export async function saveCommissionRule(staffId: string, _: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requireFeaturePermission("commission", "commission:manage");
  if (!isUuid(staffId)) return unknown;
  const t = target.safeParse(form.get("target"));
  if (!t.success) return { error: firstIssue(t.error) };
  const rate = parseDiscount(String(form.get("rate") ?? ""));
  if (!rate) return { error: "Enter a percentage like 10% or an amount per item like 5." };
  const [kind, itemId] = t.data.split(":");
  const col = { category: "category_id", service: "service_id", product: "product_id" }[kind];
  try {
    await withUser(user.id, (c) => c.query(
      `insert into commission_rules (tenant_id, staff_id, ${col ?? "category_id"}, pct, fixed) values ($1, $2, $3, $4, $5)
       on conflict (staff_id, coalesce(service_id, product_id, category_id, staff_id)) do update set pct = excluded.pct, fixed = excluded.fixed`,
      [tenant.id, staffId, col ? itemId : null, rate.kind === "pct" ? rate.value : null, rate.kind === "fixed" ? fromCents(rate.value) : null]));
  } catch (e) {
    if ((e as { code?: string }).code === "23503") return { error: "That no longer exists. Reload the page." };
    throw e;
  }
  refresh();
  return { ok: "Commission saved." };
}

export async function deleteCommissionRule(id: string) {
  const { user, tenant } = await requireFeaturePermission("commission", "commission:manage");
  if (!isUuid(id)) return;
  await withUser(user.id, (c) => c.query("delete from commission_rules where tenant_id = $1 and id = $2", [tenant.id, id]));
  refresh();
}

// ============ 1.59 attendance ============

/** Clocks the login's own staff profile in or out at the current time (attendance_guard allows nothing else). */
export async function clock(dir: "in" | "out") {
  const { user, tenant, staffId } = await requireFeature("staff");
  if (!staffId) return;
  try {
    await withUser(user.id, (c) => dir === "in"
      ? c.query("insert into attendance (tenant_id, staff_id) values ($1, $2)", [tenant.id, staffId])
      : c.query("update attendance set clock_out = now() where tenant_id = $1 and staff_id = $2 and clock_out is null", [tenant.id, staffId]));
  } catch (e) {
    if ((e as { code?: string }).code !== "23505") throw e; // clocked in already (a second tab)
  }
  refresh();
}

const localDateTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Enter a date and time.");
const shiftSchema = z.object({ clockIn: localDateTime, clockOut: z.union([z.literal(""), localDateTime]) });

/** staff:manage adds a shift or fixes one (shiftId), in salon local time. Logged (audit_attendance). */
export async function saveShift(staffId: string, shiftId: string | null, _: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requireFeaturePermission("staff", "staff:manage");
  if (!isUuid(staffId) || (shiftId && !isUuid(shiftId))) return unknown;
  const input = shiftSchema.safeParse(Object.fromEntries(form));
  if (!input.success) return { error: firstIssue(input.error) };
  const { clockIn, clockOut } = input.data;
  if (clockOut && clockOut <= clockIn) return { error: "Clock-out must be after clock-in." };
  const args = [tenant.id, staffId, clockIn, clockOut || null];
  const local = (p: string) => `${p}::timestamp at time zone (select timezone from tenants where id = $1)`;
  try {
    await withUser(user.id, (c) => shiftId
      ? c.query(`update attendance set clock_in = ${local("$3")}, clock_out = ${local("$4")} where tenant_id = $1 and staff_id = $2 and id = $5`, [...args, shiftId])
      : c.query(`insert into attendance (tenant_id, staff_id, clock_in, clock_out) values ($1, $2, ${local("$3")}, ${local("$4")})`, args));
  } catch (e) {
    if ((e as { code?: string }).code === "23505") return { error: "They’re clocked in already. Add a clock-out to the open shift first." };
    throw e;
  }
  refresh();
  return { ok: "Shift saved." };
}

export async function deleteShift(id: string) {
  const { user, tenant } = await requireFeaturePermission("staff", "staff:manage");
  if (!isUuid(id)) return;
  await withUser(user.id, (c) => c.query("delete from attendance where tenant_id = $1 and id = $2", [tenant.id, id]));
  refresh();
}

// ============ 1.15 levels ============

/** Junior, senior, director…: services can be priced per level. */
export async function addLevel(_: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requireFeaturePermission("staff", "staff:manage");
  const n = z.string().trim().min(1, "Enter a level, e.g. Senior.").max(50).safeParse(form.get("name") ?? "");
  if (!n.success) return { error: firstIssue(n.error) };
  try {
    await withUser(user.id, (c) => c.query(
      "insert into staff_levels (tenant_id, name, sort_order) select $1, $2, coalesce(max(sort_order) + 1, 0) from staff_levels where tenant_id = $1",
      [tenant.id, n.data]));
  } catch (e) {
    if ((e as { code?: string }).code === "23505") return { error: "That level already exists." };
    throw e;
  }
  refresh();
  return { ok: "Level added." };
}

/** Staff on it go back to no level (their services' own prices); its prices go too. */
export async function deleteLevel(id: string) {
  const { user, tenant } = await requireFeaturePermission("staff", "staff:manage");
  if (!isUuid(id)) return;
  await withUser(user.id, (c) => c.query("delete from staff_levels where tenant_id = $1 and id = $2", [tenant.id, id]));
  refresh();
}
