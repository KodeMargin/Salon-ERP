"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import type { FormState } from "@/components/action-form";
import { requireFeaturePermission, requirePermission } from "@/lib/auth/server";
import { toE164, type CountryCode } from "@/lib/country";
import { withUser } from "@/lib/db";
import { planLimit } from "@/lib/plans";
import { firstIssue, optional, optionalEmail } from "@/lib/validation";

// 1.02 setup wizard: the few fields a new salon needs, each step saving on its own. Settings has the rest.

const basics = z.object({
  name: z.string().trim().min(1, "Enter the salon name.").max(100),
  email: z.string().trim().toLowerCase().max(200).pipe(z.email("Enter the salon's email.")),
  phone: z.string().trim().min(1, "Enter the salon's phone number.").max(30),
  phoneCountry: z.string(),
  address: z.string().trim().min(1, "Enter the salon's address.").max(300),
  timezone: z.string().refine((tz) => Intl.supportedValuesOf("timeZone").includes(tz), "Pick a time zone."),
  currency: z.string().refine((c) => Intl.supportedValuesOf("currency").includes(c), "Pick a currency."),
});

export async function saveBasics(_: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requirePermission("settings:update");
  const input = basics.safeParse(Object.fromEntries(form));
  if (!input.success) return { error: firstIssue(input.error) };
  const b = input.data;
  const phone = toE164(b.phone, (b.phoneCountry || undefined) as CountryCode | undefined);
  if (!phone) return { error: "Enter a valid phone number: pick its country, or start it with + and the country code." };
  await withUser(user.id, (c) => c.query(
    "update tenants set name = $2, phone = $3, address = $4, timezone = $5, currency = $6, email = $7 where id = $1",
    [tenant.id, b.name, phone, b.address, b.timezone, b.currency, b.email]));
  refresh();
  return { ok: "Saved." };
}

const service = z.object({
  name: z.string().trim().min(1, "Enter the service name.").max(100),
  category: optional(50),
  duration: z.coerce.number().int("Whole minutes.").min(5, "At least 5 minutes.").max(720, "At most 12 hours."),
  price: z.string().trim().regex(/^\d{1,8}(\.\d{1,2})?$/, "Enter a price like 25 or 12.50."),
});

export async function addQuickService(_: FormState, form: FormData): Promise<FormState> {
  const { user, tenant, can } = await requireFeaturePermission("services", "services:manage");
  if (!can("prices:update")) return { error: "You need price-editing permission to add priced services." };
  const input = service.safeParse(Object.fromEntries(form));
  if (!input.success) return { error: firstIssue(input.error) };
  const s = input.data;
  await withUser(user.id, async (c) => {
    if (s.category) await c.query(
      `insert into service_categories (tenant_id, name, sort_order)
       select $1, $2, coalesce(max(sort_order) + 1, 0) from service_categories where tenant_id = $1 on conflict (tenant_id, name) do nothing`,
      [tenant.id, s.category]);
    const { rows: [created] } = await c.query<{ id: string }>(
      `insert into services (tenant_id, name, category_id, duration_min, price, sort_order)
       select $1, $2, (select id from service_categories where tenant_id = $1 and name = $3), $4, $5, coalesce(max(sort_order) + 1, 0)
         from services where tenant_id = $1 returning id`, [tenant.id, s.name, s.category, s.duration, s.price]);
    if (created && can("staff:manage")) {
      await c.query(
        "insert into staff_services (tenant_id, staff_id, service_id) select $1, id, $2 from staff where tenant_id = $1 and is_active on conflict do nothing",
        [tenant.id, created.id]);
    }
  });
  refresh();
  return { ok: `Added ${s.name}.` };
}

/** A stylist who does every service so far, on the salon's opening hours until their own are set. */
export async function addQuickStaff(_: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requireFeaturePermission("staff", "staff:manage");
  const input = z.object({ name: z.string().trim().min(1, "Enter their name.").max(100), email: optionalEmail }).safeParse(Object.fromEntries(form));
  if (!input.success) return { error: firstIssue(input.error) };
  try {
    await withUser(user.id, async (c) => {
      const { rows: [s] } = await c.query(
        `insert into staff (tenant_id, name, email, sort_order)
         select $1, $2, $3, coalesce(max(sort_order) + 1, 0) from staff where tenant_id = $1 returning id`,
        [tenant.id, input.data.name, input.data.email]);
      await c.query(
        "insert into staff_services (tenant_id, staff_id, service_id) select $1, $2, id from services where tenant_id = $1 and is_active",
        [tenant.id, s.id]);
    });
  } catch (e) {
    return planLimit(e);
  }
  refresh();
  return { ok: `Added ${input.data.name}.` };
}

/** 1.82: hides the dashboard's getting-started list. */
export async function dismissChecklist() {
  const { user, tenant } = await requirePermission("settings:update");
  await withUser(user.id, (c) => c.query("update tenants set checklist_dismissed_at = now() where id = $1", [tenant.id]));
  refresh();
}
