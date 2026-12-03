"use server";

import { randomBytes } from "node:crypto";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import type { FormState } from "@/components/action-form";
import { requireOwner, sha256 } from "@/lib/auth/server";
import { withUser } from "@/lib/db";
import { appUrl, invite, send } from "@/lib/email";
import { WEEK } from "@/lib/format";
import { checkbox, firstIssue, httpsUrl, optional, optionalEmail } from "@/lib/validation";

const isUuid = (id: string) => z.uuid().safeParse(id).success;
const unknown = { error: "Unknown staff member." };
const name = z.string().trim().min(1, "Enter the staff member’s name.").max(100);

export async function addStaff(_: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requireOwner();
  const input = z.object({ name, email: optionalEmail }).safeParse(Object.fromEntries(form));
  if (!input.success) return { error: firstIssue(input.error) };
  const id = await withUser(user.id, async (c) => {
    const { rows } = await c.query(
      `insert into staff (tenant_id, name, email, sort_order)
       select $1, $2, $3, coalesce(max(sort_order) + 1, 0) from staff where tenant_id = $1 returning id`,
      [tenant.id, input.data.name, input.data.email],
    );
    return rows[0].id as string;
  });
  redirect(`/app/staff/${id}`);
}

const staffSchema = z.object({
  name,
  email: optionalEmail,
  photoUrl: httpsUrl("The photo must be an https:// link."),
  bio: optional(1000),
  isActive: checkbox,
});

export async function saveStaff(id: string, _: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requireOwner();
  if (!isUuid(id)) return unknown;
  const input = staffSchema.safeParse(Object.fromEntries(form));
  if (!input.success) return { error: firstIssue(input.error) };
  const s = input.data;
  await withUser(user.id, (c) =>
    c.query(
      "update staff set name = $3, email = $4, photo_url = $5, bio = $6, is_active = $7 where tenant_id = $1 and id = $2",
      [tenant.id, id, s.name, s.email, s.photoUrl, s.bio, s.isActive],
    ),
  );
  refresh();
  return { ok: "Saved." };
}

export async function deleteStaff(id: string): Promise<FormState> {
  const { user, tenant } = await requireOwner();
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
  const { user, tenant } = await requireOwner();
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
  const { user, tenant } = await requireOwner();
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

/** Up to two ranges per working day (e.g. 09:00–13:00 and 14:00–18:00). */
export async function saveStaffHours(id: string, _: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requireOwner();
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

/** Entered in salon local time; Postgres turns it into UTC with the salon's zone (DST-aware). */
export async function addTimeOff(id: string, _: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requireOwner();
  if (!isUuid(id)) return unknown;
  const input = timeOffSchema.safeParse(Object.fromEntries(form));
  if (!input.success) return { error: firstIssue(input.error) };
  const t = input.data;
  // Blank times mean whole days: from the start of the first day to the end ("24:00") of the last.
  const start = `${t.fromDate} ${t.fromTime || "00:00"}`;
  const end = `${t.toDate || t.fromDate} ${t.toTime || "24:00"}`;
  if (end <= start) return { error: "The time off must end after it starts." };
  await withUser(user.id, (c) =>
    c.query(
      `insert into staff_time_off (tenant_id, staff_id, start_at, end_at, reason)
       select $1, $2, $3::timestamp at time zone t.timezone, $4::timestamp at time zone t.timezone, $5
         from tenants t where t.id = $1`,
      [tenant.id, id, start, end, t.reason],
    ),
  );
  refresh();
  return { ok: "Time off added." };
}

export async function deleteTimeOff(id: string) {
  const { user, tenant } = await requireOwner();
  if (!isUuid(id)) return;
  await withUser(user.id, (c) => c.query("delete from staff_time_off where tenant_id = $1 and id = $2", [tenant.id, id]));
  refresh();
}

/** Replaces any open invite for this staff member and returns a fresh one-time link (valid 7 days). */
export async function inviteStaff(id: string): Promise<FormState> {
  const { user, tenant } = await requireOwner();
  if (!isUuid(id)) return unknown;
  const token = randomBytes(32).toString("base64url");
  const email = await withUser(user.id, async (c) => {
    const { rows } = await c.query("select email from staff where tenant_id = $1 and id = $2", [tenant.id, id]);
    if (!rows[0]?.email) return null;
    await c.query("delete from invites where tenant_id = $1 and staff_id = $2 and used_at is null", [tenant.id, id]);
    await c.query(
      `insert into invites (tenant_id, email, role, staff_id, token_hash, expires_at)
       values ($1, $2, 'staff', $3, $4, now() + interval '7 days')`,
      [tenant.id, rows[0].email, id, sha256(token)],
    );
    return rows[0].email as string;
  });
  if (!email) return { error: "Add an email address for this staff member first." };
  refresh();
  const link = `${appUrl()}/invite/${token}`;
  after(() => send({ name: tenant.name, email: null }, invite(email, tenant.name, "staff", link)));
  // The link is shown too, for when the email lands in spam or Resend isn't set up yet.
  return { ok: `Invite emailed to ${email}. You can also send them this link (works once, expires in 7 days): ${link}` };
}
