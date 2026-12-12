"use server";

import { parsePhoneNumberFromString } from "libphonenumber-js";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { FormState } from "@/components/action-form";
import { requireFeaturePermission } from "@/lib/auth/server";
import { toE164, type CountryCode } from "@/lib/country";
import { withUser } from "@/lib/db";
import { checkbox, firstIssue, optional, optionalEmail } from "@/lib/validation";

const isUuid = (id: string) => z.uuid().safeParse(id).success;
const uuidOrBlank = z.union([z.literal(""), z.uuid()]).default("").transform((v) => v || null);
const amount = z.string().trim().regex(/^(\d{1,8}(\.\d{1,2})?)?$/, "Enter amounts like 10 or 12.50.");
const count = (msg: string) => z.string().trim().regex(/^\d{0,6}$/, msg).transform((s) => (s ? Number(s) : null));
const code = (e: unknown) => (e as { code?: string }).code;

// ============ 1.60 products ============

const productSchema = z.object({
  name: z.string().trim().min(1, "Enter the product’s name.").max(100),
  brand: optional(100),
  sku: optional(50),
  barcode: optional(50),
  supplierId: uuidOrBlank,
  taxRateId: uuidOrBlank,
  cost: amount.transform((s) => s || null),
  price: amount.transform((s) => s || "0"),
  usage: z.enum(["retail", "professional", "both"]),
  reorderLevel: count("The reorder level is a whole number of items."),
  isActive: checkbox,
});
const fields = (p: z.infer<typeof productSchema>) =>
  [p.name, p.brand, p.sku, p.barcode, p.supplierId, p.taxRateId, p.cost, p.price, p.usage, p.reorderLevel];

function productError(e: unknown): FormState {
  if (code(e) === "23505") return { error: "Another product has that SKU or barcode." };
  if (code(e) === "23503") return { error: "That supplier or tax rate no longer exists. Reload the page." };
  throw e;
}

/** A new product, with what's on the shelf today as its first stock movements. */
export async function addProduct(_: FormState, form: FormData): Promise<FormState> {
  const { user, tenant, hasFeature } = await requireFeaturePermission("inventory", "inventory:manage");
  const input = productSchema.safeParse({ ...Object.fromEntries(form), isActive: "on" });
  const opening = z.object({ retail: count("Enter stock as whole items."), pro: count("Enter stock as whole items.") })
    .safeParse({ retail: form.get("openingRetail") ?? "", pro: form.get("openingPro") ?? "" });
  if (!input.success) return { error: firstIssue(input.error) };
  if (!opening.success) return { error: firstIssue(opening.error) };
  const productData = hasFeature("suppliers") ? input.data : { ...input.data, supplierId: null };
  let id: string;
  try {
    id = await withUser(user.id, async (c) => {
      const { rows: [p] } = await c.query(
        `insert into products (tenant_id, name, brand, sku, barcode, supplier_id, tax_rate_id, cost, price, usage, reorder_level)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) returning id`, [tenant.id, ...fields(productData)]);
      const openings: [string, number | null][] = [
        ...(productData.usage !== "professional" ? [["retail", opening.data.retail] as [string, number | null]] : []),
        ...(productData.usage !== "retail" ? [["pro", opening.data.pro] as [string, number | null]] : []),
      ];
      for (const [stock, qty] of openings) {
        if (qty) await c.query("insert into stock_movements (tenant_id, product_id, stock, kind, quantity, note) values ($1, $2, $3, 'in', $4, 'Opening stock')", [tenant.id, p.id, stock, qty]);
      }
      return p.id as string;
    });
  } catch (e) {
    return productError(e);
  }
  redirect(`/app/inventory/${id}`);
}

export async function saveProduct(id: string, _: FormState, form: FormData): Promise<FormState> {
  const { user, tenant, hasFeature } = await requireFeaturePermission("inventory", "inventory:manage");
  if (!isUuid(id)) return { error: "Unknown product." };
  const input = productSchema.safeParse(Object.fromEntries(form));
  if (!input.success) return { error: firstIssue(input.error) };
  const suppliersOn = hasFeature("suppliers");
  try {
    const { rowCount } = await withUser(user.id, (c) => c.query(
      `update products set name = $3, brand = $4, sku = $5, barcode = $6,
                           supplier_id = case when $14 then $7 else supplier_id end,
                           tax_rate_id = $8, cost = $9, price = $10,
                           usage = $11, reorder_level = $12, is_active = $13
        where tenant_id = $1 and id = $2`, [tenant.id, id, ...fields(input.data), input.data.isActive, suppliersOn]));
    if (!rowCount) return { error: "Product not found." };
  } catch (e) {
    return productError(e);
  }
  refresh();
  return { ok: "Saved." };
}

export async function deleteProduct(id: string): Promise<FormState> {
  const { user, tenant } = await requireFeaturePermission("inventory", "inventory:manage");
  if (!isUuid(id)) return { error: "Unknown product." };
  try {
    await withUser(user.id, (c) => c.query("delete from products where tenant_id = $1 and id = $2", [tenant.id, id]));
  } catch (e) {
    if (code(e) === "23503") return { error: "This product has stock history. Untick “Active” to hide it instead." };
    throw e;
  }
  redirect("/app/inventory");
}

// ============ 1.61 stock movements ============

const movementSchema = z.object({
  kind: z.enum(["in", "adjust"]),
  stock: z.enum(["retail", "pro"]),
  quantity: z.string().trim().regex(/^[+-]?\d{1,6}$/, "Enter a whole number of items, e.g. 6 or -2.").transform(Number)
    .refine((n) => n !== 0, "Enter a quantity other than 0."),
  note: optional(200),
});

/** Stock in (a delivery: adds) or an adjustment (a count, breakage, used on clients: adds or takes away, with a reason). */
export async function recordStock(productId: string, _: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requireFeaturePermission("inventory", "inventory:manage");
  if (!isUuid(productId)) return { error: "Unknown product." };
  const input = movementSchema.safeParse(Object.fromEntries(form));
  if (!input.success) return { error: firstIssue(input.error) };
  const m = input.data;
  if (m.kind === "in" && m.quantity < 0) return { error: "Stock in adds items. Use an adjustment to take them away." };
  if (m.kind === "adjust" && !m.note) return { error: "Say why the stock changed." };
  const err = await withUser(user.id, async (c) => {
    const { rows: [p] } = await c.query<{ usage: string }>("select usage from products where tenant_id = $1 and id = $2", [tenant.id, productId]);
    if (!p) return { error: "Product not found." };
    if (p.usage === "retail" && m.stock === "pro") return { error: "This product is retail-only." };
    if (p.usage === "professional" && m.stock === "retail") return { error: "This product is professional-only." };
    await c.query(
      "insert into stock_movements (tenant_id, product_id, stock, kind, quantity, note) values ($1, $2, $3, $4, $5, $6)",
      [tenant.id, productId, m.stock, m.kind, m.quantity, m.note]);
    return null;
  });
  if (err) return err;
  refresh();
  return { ok: "Stock updated." };
}

const transferSchema = z.object({
  from: z.enum(["retail", "pro"]),
  quantity: z.string().trim().regex(/^\d{1,6}$/, "Enter a positive whole number.").transform(Number).refine((n) => n > 0, "Enter at least 1."),
  note: optional(200),
});

/** Moves stock between retail and professional pools for a `both` product in one transaction. */
export async function transferStock(productId: string, _: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requireFeaturePermission("inventory", "inventory:manage");
  if (!isUuid(productId)) return { error: "Unknown product." };
  const input = transferSchema.safeParse(Object.fromEntries(form));
  if (!input.success) return { error: firstIssue(input.error) };
  const { from, quantity, note } = input.data;
  const to = from === "retail" ? "pro" : "retail";
  const label = from === "retail" ? "Transfer to professional" : "Transfer to retail";
  const reason = note ? `${label}: ${note}` : label;
  const err = await withUser(user.id, async (c) => {
    const { rows: [p] } = await c.query<{ usage: string }>("select usage from products where tenant_id = $1 and id = $2", [tenant.id, productId]);
    if (!p) return { error: "Product not found." };
    if (p.usage !== "both") return { error: "Transfers only apply to products used for both retail and professional stock." };
    await c.query("insert into stock_movements (tenant_id, product_id, stock, kind, quantity, note) values ($1, $2, $3, 'adjust', $4, $5)",
      [tenant.id, productId, from, -quantity, reason]);
    await c.query("insert into stock_movements (tenant_id, product_id, stock, kind, quantity, note) values ($1, $2, $3, 'adjust', $4, $5)",
      [tenant.id, productId, to, quantity, reason]);
    return null;
  });
  if (err) return err;
  refresh();
  return { ok: `Moved ${quantity} item${quantity === 1 ? "" : "s"} to ${to === "pro" ? "professional" : "retail"} stock.` };
}

// ============ 1.64 suppliers ============

const supplierSchema = z.object({
  name: z.string().trim().min(1, "Enter the supplier’s name.").max(100),
  contact: optional(100),
  email: optionalEmail,
  phone: z.string().trim().max(30).default(""),
  notes: optional(1000),
});

function supplierInput(form: FormData, country?: CountryCode) {
  const input = supplierSchema.safeParse(Object.fromEntries(form));
  if (!input.success) return { error: firstIssue(input.error) };
  const phone = input.data.phone ? toE164(input.data.phone, country) : null;
  if (input.data.phone && !phone) return { error: "Enter a valid phone number (include + and country code for international numbers)." };
  const s = input.data;
  return { values: [s.name, s.contact, s.email, phone, s.notes] };
}

export async function addSupplier(_: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requireFeaturePermission("suppliers", "inventory:manage");
  const err = await withUser(user.id, async (c) => {
    const { rows: [t] } = await c.query<{ phone: string | null }>("select phone from tenants where id = $1", [tenant.id]);
    const country = t?.phone ? parsePhoneNumberFromString(t.phone)?.country : undefined;
    const s = supplierInput(form, country);
    if ("error" in s) return s;
    await c.query(
      "insert into suppliers (tenant_id, name, contact, email, phone, notes) values ($1, $2, $3, $4, $5, $6)", [tenant.id, ...s.values]);
    return null;
  });
  if (err) return err;
  refresh();
  return { ok: "Supplier added." };
}

export async function saveSupplier(id: string, _: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requireFeaturePermission("suppliers", "inventory:manage");
  if (!isUuid(id)) return { error: "Unknown supplier." };
  const err = await withUser(user.id, async (c) => {
    const { rows: [t] } = await c.query<{ phone: string | null }>("select phone from tenants where id = $1", [tenant.id]);
    const country = t?.phone ? parsePhoneNumberFromString(t.phone)?.country : undefined;
    const s = supplierInput(form, country);
    if ("error" in s) return s;
    await c.query(
      "update suppliers set name = $3, contact = $4, email = $5, phone = $6, notes = $7 where tenant_id = $1 and id = $2", [tenant.id, id, ...s.values]);
    return null;
  });
  if (err) return err;
  refresh();
  return { ok: "Saved." };
}

/** Its products keep going, with no supplier. */
export async function deleteSupplier(id: string) {
  const { user, tenant } = await requireFeaturePermission("suppliers", "inventory:manage");
  if (!isUuid(id)) return;
  await withUser(user.id, (c) => c.query("delete from suppliers where tenant_id = $1 and id = $2", [tenant.id, id]));
  refresh();
}
