"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import type { FormState } from "@/components/action-form";
import { requirePermission } from "@/lib/auth/server";
import { toE164, type CountryCode } from "@/lib/country";
import { withUser } from "@/lib/db";
import { checkbox, firstIssue, httpsUrl, optional, optionalEmail } from "@/lib/validation";

const timezones = Intl.supportedValuesOf("timeZone");
const currencies = Intl.supportedValuesOf("currency");

const profileSchema = z.object({
  name: z.string().trim().min(1, "Enter the salon name.").max(100),
  logoUrl: httpsUrl("The logo must be an https:// link."),
  brandColor: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Pick a brand colour."),
  phone: z.string().trim().max(30),
  phoneCountry: z.string(),
  email: optionalEmail,
  address: optional(300),
  instagram: optional(100)
    .transform((s) => s && s.replace(/^(https?:\/\/)?(www\.)?instagram\.com\//i, "").replace(/^@/, "").replace(/\/$/, ""))
    .refine((s) => !s || /^[A-Za-z0-9._]{1,30}$/.test(s), "Enter an Instagram handle, e.g. @yoursalon."),
  about: optional(1000),
  timezone: z.string(),
  currency: z.string().refine((c) => currencies.includes(c), "Pick a currency."),
});

export async function saveProfile(_: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requirePermission("settings:update");
  const input = profileSchema.safeParse(Object.fromEntries(form));
  if (!input.success) return { error: firstIssue(input.error) };
  const p = input.data;
  // The current zone may be an alias missing from Intl's canonical list; keep accepting it.
  if (!timezones.includes(p.timezone) && p.timezone !== tenant.timezone) return { error: "Pick a time zone." };
  const phone = p.phone ? toE164(p.phone, (p.phoneCountry || undefined) as CountryCode | undefined) : null;
  if (p.phone && !phone) return { error: "Enter a valid phone number: pick its country, or start it with + and the country code." };

  await withUser(user.id, (c) =>
    c.query(
      `update tenants set name = $2, logo_url = $3, brand_color = $4, phone = $5, email = $6, address = $7,
              instagram = $8, about = $9, timezone = $10, currency = $11
        where id = $1`,
      [tenant.id, p.name, p.logoUrl, p.brandColor.toLowerCase(), phone, p.email, p.address, p.instagram, p.about, p.timezone, p.currency],
    ),
  );
  refresh();
  return { ok: "Profile saved." };
}

const time = z.string().regex(/^\d{2}:\d{2}$/, "Enter opening hours as HH:MM.");

export async function saveHours(_: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requirePermission("settings:update");
  const days: { weekday: number; open: string; close: string }[] = [];
  for (let weekday = 0; weekday <= 6; weekday++) {
    if (!form.get(`open_${weekday}`)) continue; // closed
    const open = time.safeParse(form.get(`from_${weekday}`));
    const close = time.safeParse(form.get(`to_${weekday}`));
    if (!open.success || !close.success) return { error: "Enter an opening and closing time for every open day." };
    // "HH:MM" compares correctly as a string.
    if (close.data <= open.data) return { error: "Closing time must be after opening time." };
    days.push({ weekday, open: open.data, close: close.data });
  }

  // ponytail: one range per weekday; the table allows several if a salon needs a lunch break.
  await withUser(user.id, async (c) => {
    await c.query("delete from business_hours where tenant_id = $1", [tenant.id]);
    await c.query(
      `insert into business_hours (tenant_id, weekday, open_time, close_time)
       select $1, * from unnest($2::int2[], $3::time[], $4::time[])`,
      [tenant.id, days.map((d) => d.weekday), days.map((d) => d.open), days.map((d) => d.close)],
    );
  });
  refresh();
  return { ok: "Business hours saved." };
}

const rulesSchema = z.object({
  slotInterval: z.coerce.number().int().refine((v) => [5, 10, 15, 20, 30, 60].includes(v), "Pick a slot interval."),
  minNotice: z.coerce.number().int("Minimum notice must be whole minutes.").min(0).max(10080, "Minimum notice can be at most 7 days."),
  maxAdvance: z.coerce.number().int().min(1, "Allow booking at least 1 day ahead.").max(365, "Booking ahead is limited to 365 days."),
  buffer: z.coerce.number().int("Buffer must be whole minutes.").min(0).max(240, "Buffer can be at most 240 minutes."),
});

export async function saveRules(_: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requirePermission("settings:update");
  const input = rulesSchema.safeParse(Object.fromEntries(form));
  if (!input.success) return { error: firstIssue(input.error) };
  const r = input.data;
  await withUser(user.id, (c) =>
    c.query(
      "update tenants set slot_interval_min = $2, min_notice_min = $3, max_advance_days = $4, buffer_min = $5 where id = $1",
      [tenant.id, r.slotInterval, r.minNotice, r.maxAdvance, r.buffer],
    ),
  );
  refresh();
  return { ok: "Booking rules saved." };
}

const closureSchema = z.object({
  date: z.iso.date("Pick a date."),
  reason: optional(200),
});

export async function addClosure(_: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requirePermission("settings:update");
  const input = closureSchema.safeParse(Object.fromEntries(form));
  if (!input.success) return { error: firstIssue(input.error) };
  await withUser(user.id, (c) =>
    c.query("insert into closures (tenant_id, date, reason) values ($1, $2, $3)", [tenant.id, input.data.date, input.data.reason]),
  );
  refresh();
  return { ok: "Closure added." };
}

export async function deleteClosure(id: string) {
  const { user, tenant } = await requirePermission("settings:update");
  if (!z.uuid().safeParse(id).success) return;
  await withUser(user.id, (c) => c.query("delete from closures where id = $1 and tenant_id = $2", [id, tenant.id]));
  refresh();
}

// ============ 1.08 tax (D4) and receipts ============

export async function saveTaxMode(_: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requirePermission("settings:update");
  const inclusive = form.get("pricesIncludeTax") === "yes";
  await withUser(user.id, (c) => c.query("update tenants set prices_include_tax = $2 where id = $1", [tenant.id, inclusive]));
  refresh();
  return { ok: "Tax setting saved." };
}

const taxRateSchema = z.object({
  name: z.string().trim().min(1, "Enter a name, e.g. VAT.").max(50),
  // kept as a string so numeric(5,2) gets it exactly
  rate: z.string().trim().regex(/^\d{1,2}(\.\d{1,2})?$/, "Enter a rate from 0 to 99.99, e.g. 18 or 7.5."),
});

export async function addTaxRate(_: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requirePermission("settings:update");
  const input = taxRateSchema.safeParse(Object.fromEntries(form));
  if (!input.success) return { error: firstIssue(input.error) };
  await withUser(user.id, (c) =>
    c.query("insert into tax_rates (tenant_id, name, rate) values ($1, $2, $3)", [tenant.id, input.data.name, input.data.rate]),
  );
  refresh();
  return { ok: "Tax rate added." };
}

/** Services on this rate go back to no tax (on delete set null). */
export async function deleteTaxRate(id: string) {
  const { user, tenant } = await requirePermission("settings:update");
  if (!z.uuid().safeParse(id).success) return;
  await withUser(user.id, (c) => c.query("delete from tax_rates where id = $1 and tenant_id = $2", [id, tenant.id]));
  refresh();
}

const receiptSchema = z.object({
  header: optional(500),
  footer: optional(500),
  showLogo: checkbox,
  taxId: optional(50),
});

export async function saveReceipt(_: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requirePermission("settings:update");
  const input = receiptSchema.safeParse(Object.fromEntries(form));
  if (!input.success) return { error: firstIssue(input.error) };
  const r = input.data;
  await withUser(user.id, (c) =>
    c.query("update tenants set receipt_header = $2, receipt_footer = $3, receipt_show_logo = $4, tax_id = $5 where id = $1",
      [tenant.id, r.header, r.footer, r.showLogo, r.taxId]),
  );
  refresh();
  return { ok: "Receipt saved." };
}
