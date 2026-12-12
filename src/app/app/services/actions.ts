"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import type { FormState } from "@/components/action-form";
import { requireFeaturePermission } from "@/lib/auth/server";
import { withUser, type Db } from "@/lib/db";
import { SERVICE_MENU } from "@/lib/service-menu";
import { checkbox, firstIssue, optional } from "@/lib/validation";

const isUuid = (id: string) => z.uuid().safeParse(id).success;
// kept as a string so numeric(10,2) gets it exactly
const money = z.string().trim().regex(/^\d{1,8}(\.\d{1,2})?$/, "Enter a price like 25 or 12.50.");
const minutes = (what: string) => z.coerce.number().int(`${what} must be whole minutes.`).min(5, `${what} must be at least 5 minutes.`).max(720, `${what} can be at most 12 hours.`);

const serviceSchema = z.object({
  id: z.union([z.literal(""), z.uuid()]).optional(),
  name: z.string().trim().min(1, "Enter the service name.").max(100),
  category: optional(50),
  description: optional(1000),
  duration: minutes("Duration"),
  price: money.optional(), // absent without prices:update (the field is disabled)
  buffer: z.union([z.literal(""), z.coerce.number().int().min(0).max(240, "The buffer can be at most 240 minutes.")]).transform((v) => (v === "" ? null : v)),
  priceFrom: checkbox,
  isActive: checkbox,
  isAddon: checkbox,
  taxRateId: z.union([z.literal(""), z.uuid()]).optional().transform((v) => v || null),
});

/** The category with this name, created at the end of the list if it's new (1.13). */
async function categoryId(c: Db, tenantId: string, name: string | null) {
  if (!name) return null;
  await c.query(
    `insert into service_categories (tenant_id, name, sort_order)
     select $1, $2, coalesce(max(sort_order) + 1, 0) from service_categories where tenant_id = $1 on conflict (tenant_id, name) do nothing`,
    [tenantId, name]);
  return (await c.query("select id from service_categories where tenant_id = $1 and name = $2", [tenantId, name])).rows[0].id as string;
}

/**
 * Service, its category, add-ons (1.16), resources (1.18) and, with prices:update, its prices: base and per level (1.15).
 * Without prices:update the price fields are disabled and not sent; the price_guard trigger refuses them anyway.
 */
export async function saveService(_: FormState, form: FormData): Promise<FormState> {
  const { user, tenant, can } = await requireFeaturePermission("services", "services:manage");
  const input = serviceSchema.safeParse(Object.fromEntries(form));
  if (!input.success) return { error: firstIssue(input.error) };
  const s = input.data;
  const pricing = can("prices:update");
  const addons = form.getAll("addon").map(String).filter(isUuid);
  const resources = form.getAll("resource").map(String).filter(isUuid);
  const levelPrices: [string, string, number | null][] = [];
  if (pricing) {
    const levelIds = new Set<string>();
    for (const [k] of form) {
      if (k.startsWith("lp_price_")) levelIds.add(k.slice(9));
      else if (k.startsWith("lp_dur_")) levelIds.add(k.slice(7));
    }
    for (const level of levelIds) {
      const rawPrice = String(form.get(`lp_price_${level}`) ?? "").trim();
      const dur = String(form.get(`lp_dur_${level}`) ?? "").trim();
      if (!rawPrice && !dur) continue;
      if (!isUuid(level)) return { error: "Unknown staff level." };
      const price = rawPrice ? money.safeParse(rawPrice) : { success: true as const, data: s.price ?? "0" };
      if (!price.success) return { error: "Enter level prices like 25 or 12.50." };
      const d = dur ? minutes("A level's duration").safeParse(dur) : null;
      if (d && !d.success) return { error: firstIssue(d.error) };
      levelPrices.push([level, price.data, d ? d.data : null]);
    }
  }

  await withUser(user.id, async (c) => {
    const cat = await categoryId(c, tenant.id, s.category);
    const active = !s.id && !pricing ? false : s.isActive;
    const values = [tenant.id, s.name, cat, s.description, s.duration, s.buffer, active, s.isAddon, s.taxRateId];
    const id: string = s.id
      ? (await c.query(
          `update services set name = $2, category_id = $3, description = $4, duration_min = $5, buffer_min = $6, is_active = $7, is_addon = $8,
                  tax_rate_id = $9 where tenant_id = $1 and id = $10 returning id`, [...values, s.id])).rows[0]?.id
      : (await c.query(
          `insert into services (tenant_id, name, category_id, description, duration_min, buffer_min, is_active, is_addon, tax_rate_id, sort_order)
           select $1, $2, $3, $4, $5, $6, $7, $8, $9, coalesce(max(sort_order) + 1, 0) from services where tenant_id = $1 returning id`, values)).rows[0].id;
    if (!id) return;
    if (pricing) {
      await c.query("update services set price = $3, price_from = $4 where tenant_id = $1 and id = $2", [tenant.id, id, s.price ?? "0", s.priceFrom]);
      await c.query("delete from service_level_prices where tenant_id = $1 and service_id = $2", [tenant.id, id]);
      await c.query(
        `insert into service_level_prices (tenant_id, service_id, level_id, price, duration_min)
         select $1, $2, * from unnest($3::uuid[], $4::numeric[], $5::int[])`,
        [tenant.id, id, levelPrices.map((l) => l[0]), levelPrices.map((l) => l[1]), levelPrices.map((l) => l[2])]);
    }
    // An add-on has no add-ons of its own.
    await c.query("delete from service_addons where tenant_id = $1 and service_id = $2", [tenant.id, id]);
    if (!s.isAddon) await c.query(
      `insert into service_addons (tenant_id, service_id, addon_id)
       select $1, $2, v.id from services v where v.tenant_id = $1 and v.id = any($3) and v.is_addon and v.id <> $2`, [tenant.id, id, addons]);
    // Who does it: the same links as the Staff page edits, so it needs staff:manage (RLS checks it too).
    if (form.has("staffField") && can("staff:manage")) {
      await c.query("delete from staff_services where tenant_id = $1 and service_id = $2", [tenant.id, id]);
      await c.query("insert into staff_services (tenant_id, staff_id, service_id) select $1, unnest($3::uuid[]), $2",
        [tenant.id, id, form.getAll("staff").map(String).filter(isUuid)]);
    }
    await c.query("delete from service_resources where tenant_id = $1 and service_id = $2", [tenant.id, id]);
    await c.query("insert into service_resources (tenant_id, service_id, resource_id) select $1, $2, unnest($3::uuid[])", [tenant.id, id, resources]);
    await c.query("delete from service_categories k where tenant_id = $1 and not exists (select 1 from services v where v.category_id = k.id)", [tenant.id]);
  });
  refresh();
  return { ok: s.id ? "Service saved." : "Service added." };
}

/** Swap with the neighbour in `ids` and renumber 0..n (handles default-0 ties). */
async function reorder(c: Db, table: "services" | "service_categories" | "bundles", tenantId: string, ids: string[], id: string, dir: "up" | "down") {
  const i = ids.indexOf(id), j = dir === "up" ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= ids.length) return;
  [ids[i], ids[j]] = [ids[j], ids[i]];
  await c.query(
    `update ${table} s set sort_order = o.n - 1 from unnest($2::uuid[]) with ordinality o(id, n) where s.tenant_id = $1 and s.id = o.id`,
    [tenantId, ids]);
}

/** Within its category. */
export async function moveService(id: string, dir: "up" | "down") {
  const { user, tenant } = await requireFeaturePermission("services", "services:manage");
  if (!isUuid(id)) return;
  await withUser(user.id, async (c) => {
    const { rows } = await c.query(
      `select id from services
        where tenant_id = $1 and category_id is not distinct from (select category_id from services where id = $2 and tenant_id = $1)
        order by sort_order, name, id`, [tenant.id, id]);
    await reorder(c, "services", tenant.id, rows.map((r) => r.id), id, dir);
  });
  refresh();
}

/** 1.13: category order, followed by the booking page. */
export async function moveCategory(id: string, dir: "up" | "down") {
  const { user, tenant } = await requireFeaturePermission("services", "services:manage");
  if (!isUuid(id)) return;
  await withUser(user.id, async (c) => {
    const { rows } = await c.query("select id from service_categories where tenant_id = $1 order by sort_order, name, id", [tenant.id]);
    await reorder(c, "service_categories", tenant.id, rows.map((r) => r.id), id, dir);
  });
  refresh();
}

export async function deleteService(id: string): Promise<FormState> {
  const { user, tenant } = await requireFeaturePermission("services", "services:manage");
  if (!isUuid(id)) return { error: "Unknown service." };
  try {
    await withUser(user.id, (c) => c.query("delete from services where id = $1 and tenant_id = $2", [id, tenant.id]));
  } catch (e) {
    // bookings keep their service: hide it instead of deleting history
    if ((e as { code?: string }).code === "23503") return { error: "This service has bookings. Turn off “Show on the booking page” to hide it instead." };
    throw e;
  }
  refresh();
  return { ok: "Service deleted." };
}

// ============ 1.17 packages ============

const bundleSchema = z.object({
  id: z.union([z.literal(""), z.uuid()]).optional(),
  name: z.string().trim().min(1, "Enter the package name.").max(100),
  description: optional(1000),
  price: money.optional(),
  isActive: checkbox,
});

export async function saveBundle(_: FormState, form: FormData): Promise<FormState> {
  const { user, tenant, can } = await requireFeaturePermission("services", "services:manage");
  const input = bundleSchema.safeParse(Object.fromEntries(form));
  if (!input.success) return { error: firstIssue(input.error) };
  const b = input.data;
  const services = [...new Set([0, 1, 2, 3, 4, 5].map((i) => String(form.get(`svc_${i}`) ?? "")).filter(isUuid))];
  if (services.length < 2) return { error: "A package needs at least two different services." };
  const active = !b.id && !can("prices:update") ? false : b.isActive;
  await withUser(user.id, async (c) => {
    const id: string = b.id
      ? (await c.query("update bundles set name = $2, description = $3, is_active = $4 where tenant_id = $1 and id = $5 returning id",
          [tenant.id, b.name, b.description, active, b.id])).rows[0]?.id
      : (await c.query(
          // price is not null; 0 passes price_guard, and the real price is set below when allowed
          `insert into bundles (tenant_id, name, description, is_active, sort_order, price)
           select $1, $2, $3, $4, coalesce(max(sort_order) + 1, 0), 0 from bundles where tenant_id = $1 returning id`,
          [tenant.id, b.name, b.description, active])).rows[0].id;
    if (!id) return;
    if (can("prices:update")) await c.query("update bundles set price = $3 where tenant_id = $1 and id = $2", [tenant.id, id, b.price ?? "0"]);
    await c.query("delete from bundle_services where tenant_id = $1 and bundle_id = $2", [tenant.id, id]);
    await c.query(
      "insert into bundle_services (tenant_id, bundle_id, position, service_id) select $1, $2, n, id from unnest($3::uuid[]) with ordinality u(id, n)",
      [tenant.id, id, services]);
  });
  refresh();
  return { ok: b.id ? "Package saved." : "Package added." };
}

export async function moveBundle(id: string, dir: "up" | "down") {
  const { user, tenant } = await requireFeaturePermission("services", "services:manage");
  if (!isUuid(id)) return;
  await withUser(user.id, async (c) => {
    const { rows } = await c.query("select id from bundles where tenant_id = $1 order by sort_order, name, id", [tenant.id]);
    await reorder(c, "bundles", tenant.id, rows.map((r) => r.id), id, dir);
  });
  refresh();
}

export async function deleteBundle(id: string): Promise<FormState> {
  const { user, tenant } = await requireFeaturePermission("services", "services:manage");
  if (!isUuid(id)) return { error: "Unknown package." };
  await withUser(user.id, (c) => c.query("delete from bundles where tenant_id = $1 and id = $2", [tenant.id, id]));
  refresh();
  return { ok: "Package deleted." };
}

// ============ 1.18 resources ============

const resourceSchema = z.object({
  id: z.union([z.literal(""), z.uuid()]).optional(),
  name: z.string().trim().min(1, "Enter a name, e.g. Treatment room.").max(100),
  kind: z.enum(["room", "equipment"]),
  quantity: z.coerce.number().int().min(1, "At least 1.").max(50, "At most 50."),
});

export async function saveResource(_: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requireFeaturePermission("services", "services:manage");
  const input = resourceSchema.safeParse(Object.fromEntries(form));
  if (!input.success) return { error: firstIssue(input.error) };
  const r = input.data;
  await withUser(user.id, (c) => r.id
    ? c.query("update resources set name = $3, kind = $4, quantity = $5 where tenant_id = $1 and id = $2", [tenant.id, r.id, r.name, r.kind, r.quantity])
    : c.query("insert into resources (tenant_id, name, kind, quantity) values ($1, $2, $3, $4)", [tenant.id, r.name, r.kind, r.quantity]));
  refresh();
  return { ok: r.id ? "Saved." : "Resource added." };
}

export async function deleteResource(id: string): Promise<FormState> {
  const { user, tenant } = await requireFeaturePermission("services", "services:manage");
  if (!isUuid(id)) return { error: "Unknown resource." };
  await withUser(user.id, (c) => c.query("delete from resources where tenant_id = $1 and id = $2", [tenant.id, id]));
  refresh();
  return { ok: "Resource deleted." };
}

/**
 * Adds the ticked services from the ready-made menu (src/lib/service-menu.ts), plus any the salon typed in a category's
 * "Add your own" card, each with its minutes and price, in its category, done by the staff ticked for that category.
 * Menu names come from the menu, not the form; ones the salon already has (any case) are skipped.
 */
export async function addFromMenu(_: FormState, form: FormData): Promise<FormState> {
  const { user, tenant, can } = await requireFeaturePermission("services", "services:manage");
  const pricing = can("prices:update");
  const picks: { category: string; name: string; minutes: number; price: string; staff: string[] }[] = [];
  for (const pick of form.getAll("pick").map(String)) {
    const [ci, si] = pick.split(":").map(Number);
    const cat = SERVICE_MENU[ci], item = cat?.services[si];
    if (!item) continue;
    const name = item[0];
    const mins = minutes(name).safeParse(form.get(`min_${pick}`));
    if (!mins.success) return { error: firstIssue(mins.error) };
    const price = pricing ? money.safeParse(form.get(`price_${pick}`)) : { success: true as const, data: "0" };
    if (!price.success) return { error: `Enter a price for ${name}, like 2500 or 12.50.` };
    picks.push({ category: cat.category, name, minutes: mins.data, price: price.data,
      staff: can("staff:manage") ? form.getAll(`staff_${ci}`).map(String).filter(isUuid) : [] });
  }
  // The salon's own services, typed into a category's "Add your own" card.
  for (const key of form.getAll("own").map(String)) {
    const cat = SERVICE_MENU[Number(key.split(":")[0])];
    if (!cat) continue;
    const name = z.string().trim().min(1, "Enter a name for your own service.").max(100).safeParse(form.get(`own_name_${key}`));
    if (!name.success) return { error: firstIssue(name.error) };
    const mins = minutes(name.data).safeParse(form.get(`own_min_${key}`));
    if (!mins.success) return { error: firstIssue(mins.error) };
    const price = pricing ? money.safeParse(form.get(`own_price_${key}`)) : { success: true as const, data: "0" };
    if (!price.success) return { error: `Enter a price for ${name.data}, like 2500 or 12.50.` };
    picks.push({ category: cat.category, name: name.data, minutes: mins.data, price: price.data,
      staff: can("staff:manage") ? form.getAll(`staff_${key.split(":")[0]}`).map(String).filter(isUuid) : [] });
  }
  if (!picks.length) return { error: "Tick the services you offer first." };

  const added = await withUser(user.id, async (c) => {
    let n = 0;
    for (const p of picks) {
      const cat = await categoryId(c, tenant.id, p.category);
      const { rows: [row] } = await c.query(
        `insert into services (tenant_id, name, category_id, duration_min, price, sort_order)
         select $1, $2, $3, $4, $5, coalesce(max(sort_order) + 1, 0) from services where tenant_id = $1
         having not exists (select 1 from services where tenant_id = $1 and lower(name) = lower($2)) -- an aggregate always returns a row; HAVING can drop it
         returning id`, [tenant.id, p.name, cat, p.minutes, p.price]);
      if (!row) continue;
      n++;
      if (p.staff.length) await c.query("insert into staff_services (tenant_id, staff_id, service_id) select $1, unnest($3::uuid[]), $2", [tenant.id, row.id, p.staff]);
    }
    await c.query("delete from service_categories k where tenant_id = $1 and not exists (select 1 from services v where v.category_id = k.id)", [tenant.id]);
    return n;
  });
  refresh();
  return added ? { ok: `Added ${added} service${added === 1 ? "" : "s"}.` } : { error: "You already have all of those." };
}
