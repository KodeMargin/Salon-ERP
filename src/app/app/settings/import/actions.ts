"use server";

import { parsePhoneNumberFromString } from "libphonenumber-js";
import { refresh } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/lib/auth/server";
import { toE164, type CountryCode } from "@/lib/country";
import { pool, withUser, type Db } from "@/lib/db";
import { IMPORT_FIELDS, MAX_IMPORT_ROWS, type ImportKind } from "./fields";

export type ImportResult = { error?: string; created?: number; skipped?: { row: number; reason: string }[]; dryRun?: boolean };

const DRY_RUN = Symbol("dry run");
const PERMS = {
  clients: ["customers:update", "bookings:create"], // creating a customer is a booking permission (RLS customers_insert)
  services: ["services:manage", "prices:update"],
  products: ["inventory:manage"],
  staff: ["staff:manage"],
} as const;

const text = (max: number) => z.string().trim().max(max, `Longer than ${max} characters.`).transform((s) => s || null);
/** "€25", "25.50", "25,50" → "25.50"; blank → null. */
const money = z.string().trim().transform((s) => s.replace(/[^\d.,]/g, "").replace(/^(\d+),(\d{1,2})$/, "$1.$2").replace(/,/g, ""))
  .refine((s) => s === "" || /^\d{1,8}(\.\d{1,2})?$/.test(s), "Not a price.").transform((s) => s || null);
const count = z.string().trim().refine((s) => s === "" || /^-?\d{1,6}$/.test(s), "Not a whole number.").transform((s) => (s ? Number(s) : null));

/**
 * 1.09: imports mapped CSV rows (row 1 is the heading, so data starts at row 2). Each row is checked, duplicates of what's
 * already there (or earlier in the file) are skipped, and each insert runs in a savepoint so one bad row doesn't stop the rest.
 * A dry run does exactly the same, then rolls everything back.
 */
export async function importRows(kind: ImportKind, rows: Record<string, string>[], dryRun: boolean): Promise<ImportResult> {
  if (!(kind in PERMS)) return { error: "Pick what to import." };
  const { user, tenant, can, hasFeature } = await requirePermission("customers:update", "services:manage", "inventory:manage", "staff:manage");
  if (!PERMS[kind].every(can)) return { error: `You need ${PERMS[kind].join(" and ")} to import ${kind}.` };
  const targetFeature = { clients: "customers", services: "services", products: "inventory", staff: "staff" } as const;
  if (!hasFeature("data_import") || !hasFeature(targetFeature[kind])) return { error: "Import is switched off for this salon." };
  if (!Array.isArray(rows) || rows.length === 0) return { error: "The file has no rows." };
  if (rows.length > MAX_IMPORT_ROWS) return { error: `At most ${MAX_IMPORT_ROWS} rows at a time. Split the file.` };
  const keys = IMPORT_FIELDS[kind].map((f) => f.key);
  const clean = rows.map((r) => Object.fromEntries(keys.map((k) => [k, typeof r?.[k] === "string" ? r[k] : ""])));

  const skipped: ImportResult["skipped"] & object = [];
  let created = 0;
  try {
    await withUser(user.id, async (c) => {
      const seen = new Set<string>();
      const add = IMPORTERS[kind];
      const ctx = await add.prepare(c, tenant.id);
      for (const [i, r] of clean.entries()) {
        const row = i + 2;
        const out = add.check(r, ctx);
        if (typeof out === "string") { skipped.push({ row, reason: out }); continue; }
        const dup = out.dupKeys.find((k) => seen.has(k) || ctx.existing.has(k));
        if (dup) { skipped.push({ row, reason: `Already there (${dup.slice(dup.indexOf(":") + 1)}).` }); continue; }
        await c.query("savepoint r");
        try {
          await add.insert(c, tenant.id, out.values);
          await c.query("release savepoint r");
          out.dupKeys.forEach((k) => seen.add(k));
          created++;
        } catch (e) {
          await c.query("rollback to savepoint r");
          skipped.push({ row, reason: (e as Error).message });
        }
      }
      if (dryRun) throw DRY_RUN;
    });
  } catch (e) {
    if (e !== DRY_RUN) throw e;
    return { created, skipped, dryRun: true };
  }
  await pool.query(
    "insert into audit_log (tenant_id, actor, action, entity, entity_id, label) values ($1, $2, 'data.imported', 'tenant', $1, $3)",
    [tenant.id, user.id, `${created} ${kind}`]);
  refresh();
  return { created, skipped, dryRun: false };
}

type Ctx = { existing: Set<string>; country?: CountryCode };
type Importer = {
  prepare(c: Db, tenantId: string): Promise<Ctx>;
  /** The values to insert and the keys that make a duplicate, or why the row is skipped. */
  check(r: Record<string, string>, ctx: Ctx): { values: unknown[]; dupKeys: string[] } | string;
  insert(c: Db, tenantId: string, values: unknown[]): Promise<unknown>;
};

/** National numbers in the file are the salon's country. */
async function salonCountry(c: Db, tenantId: string) {
  const { rows: [t] } = await c.query("select phone from tenants where id = $1", [tenantId]);
  return t.phone ? parsePhoneNumberFromString(t.phone)?.country : undefined;
}
const email = z.string().trim().toLowerCase().pipe(z.union([z.literal(""), z.email("Not a valid email.")]));

const first = (e: z.ZodError) => `${e.issues[0].path.join(".")}: ${e.issues[0].message}`;

const IMPORTERS: Record<ImportKind, Importer> = {
  clients: {
    async prepare(c, tenantId) {
      const { rows } = await c.query(
        "select lower(trim(name)) name, lower(email) email, phone from customers where tenant_id = $1 and anonymised_at is null", [tenantId]);
      return {
        existing: new Set(rows.flatMap((r) => [r.email && `email:${r.email}`, r.phone && `name_phone:${r.name}|${r.phone}`].filter(Boolean))),
        country: await salonCountry(c, tenantId),
      };
    },
    check(r, ctx) {
      const p = z.object({
        name: text(100), email,
        birthday: z.string().trim().refine((s) => s === "" || z.iso.date().safeParse(s).success, "Write it as YYYY-MM-DD."),
        gender: text(30), source: text(60), notes: text(2000), tags: z.string(), phone: z.string().trim(), first: z.string(), last: z.string(),
      }).safeParse(r);
      if (!p.success) return first(p.error);
      const v = p.data, name = v.name ?? ([v.first.trim(), v.last.trim()].filter(Boolean).join(" ").slice(0, 100) || null);
      if (!name) return "No name.";
      const phone = v.phone ? toE164(v.phone, ctx.country) : null;
      if (v.phone && !phone) return `phone: ${v.phone} isn't a valid number (add + and the country code).`;
      const tags = [...new Set(v.tags.split(/[,;|]/).map((t) => t.trim()).filter(Boolean))].slice(0, 20);
      return {
        values: [name, v.email || null, phone, v.notes, v.birthday || null, v.gender, v.source, tags],
        dupKeys: [v.email && `email:${v.email}`, phone && `name_phone:${name.toLowerCase()}|${phone}`].filter((k): k is string => !!k),
      };
    },
    insert: (c, t, v) => c.query(
      `insert into customers (tenant_id, name, email, phone, notes, birthday, gender, source, tags)
       values ($1, $2, $3, $4, seal($5), $6, $7, $8, $9)`, [t, ...v]),
  },

  services: {
    async prepare(c, tenantId) {
      const { rows } = await c.query("select lower(name) n from services where tenant_id = $1", [tenantId]);
      return { existing: new Set(rows.map((r) => `name:${r.n}`)) };
    },
    check(r) {
      const p = z.object({
        name: text(100), category: text(50), description: text(1000), price: money,
        duration: z.coerce.number("Whole minutes.").int("Whole minutes.").min(5, "At least 5 minutes.").max(720, "At most 720 minutes."),
      }).safeParse(r);
      if (!p.success) return first(p.error);
      const v = p.data;
      if (!v.name) return "No name.";
      if (v.price === null) return "price: No price.";
      return { values: [v.name, v.category, v.description, v.duration, v.price], dupKeys: [`name:${v.name.toLowerCase()}`] };
    },
    async insert(c, t, [name, category, description, duration, price]) {
      if (category) await c.query(
        `insert into service_categories (tenant_id, name, sort_order)
         select $1, $2, coalesce(max(sort_order) + 1, 0) from service_categories where tenant_id = $1 on conflict (tenant_id, name) do nothing`,
        [t, category]);
      return c.query(
        `insert into services (tenant_id, name, category_id, description, duration_min, price, sort_order)
         select $1, $2, (select id from service_categories where tenant_id = $1 and name = $3), $4, $5, $6, coalesce(max(sort_order) + 1, 0)
           from services where tenant_id = $1`, [t, name, category, description, duration, price]);
    },
  },

  products: {
    async prepare(c, tenantId) {
      const { rows } = await c.query("select lower(name) n, lower(sku) sku, barcode from products where tenant_id = $1", [tenantId]);
      return { existing: new Set(rows.flatMap((r) => [`name:${r.n}`, r.sku && `SKU:${r.sku}`, r.barcode && `barcode:${r.barcode}`].filter(Boolean))) };
    },
    check(r) {
      const p = z.object({
        name: text(100), brand: text(100), sku: text(50), barcode: text(50), cost: money, price: money, stock: count, reorder: count,
        usage: z.string().trim().toLowerCase().transform((s) => (s.startsWith("pro") ? "professional" : s === "both" ? "both" : s === "" || s === "retail" ? "retail" : null))
          .refine((s) => s !== null, "Write retail, professional or both."),
      }).safeParse(r);
      if (!p.success) return first(p.error);
      const v = p.data;
      if (!v.name) return "No name.";
      if ((v.reorder ?? 0) < 0 || (v.stock ?? 0) < 0) return "Stock and reorder level can't be negative.";
      return {
        values: [v.name, v.brand, v.sku, v.barcode, v.cost, v.price ?? "0", v.usage, v.reorder, v.stock],
        dupKeys: [`name:${v.name.toLowerCase()}`, v.sku && `SKU:${v.sku.toLowerCase()}`, v.barcode && `barcode:${v.barcode}`].filter((k): k is string => !!k),
      };
    },
    async insert(c, t, [name, brand, sku, barcode, cost, price, usage, reorder, stock]) {
      const { rows: [p] } = await c.query(
        `insert into products (tenant_id, name, brand, sku, barcode, cost, price, usage, reorder_level)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`, [t, name, brand, sku, barcode, cost, price, usage, reorder]);
      if (stock) await c.query(
        "insert into stock_movements (tenant_id, product_id, stock, kind, quantity, note) values ($1, $2, $3, 'in', $4, 'Opening stock (import)')",
        [t, p.id, usage === "professional" ? "pro" : "retail", stock]);
    },
  },

  // Only the profile: hours and services are set per person afterwards. Active staff past the plan's limit fail the
  // plan_limit trigger (PL001), so those rows are skipped with the plan's message.
  staff: {
    async prepare(c, tenantId) {
      const { rows } = await c.query("select lower(name) n, lower(email) email, phone from staff where tenant_id = $1", [tenantId]);
      return {
        existing: new Set(rows.flatMap((r) => [`name:${r.n}`, r.email && `email:${r.email}`, r.phone && `phone:${r.phone}`].filter(Boolean))),
        country: await salonCountry(c, tenantId),
      };
    },
    check(r, ctx) {
      const p = z.object({
        name: text(100), email, phone: z.string().trim(), bio: text(1000),
        experience: z.string().trim().refine((s) => s === "" || (/^\d{1,2}$/.test(s) && Number(s) <= 70), "Whole years, 0 to 70.")
          .transform((s) => (s ? Number(s) : null)),
      }).safeParse(r);
      if (!p.success) return first(p.error);
      const v = p.data;
      if (!v.name) return "No name.";
      const phone = v.phone ? toE164(v.phone, ctx.country) : null;
      if (v.phone && !phone) return `phone: ${v.phone} isn't a valid number (add + and the country code).`;
      return {
        values: [v.name, v.email || null, phone, v.bio, v.experience],
        dupKeys: [`name:${v.name.toLowerCase()}`, v.email && `email:${v.email}`, phone && `phone:${phone}`].filter((k): k is string => !!k),
      };
    },
    insert: (c, t, v) => c.query(
      `insert into staff (tenant_id, name, email, phone, bio, experience_years, sort_order)
       select $1, $2, $3, $4, $5, $6, coalesce(max(sort_order) + 1, 0) from staff where tenant_id = $1`, [t, ...v]),
  },
};
