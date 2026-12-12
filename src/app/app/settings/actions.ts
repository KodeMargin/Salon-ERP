"use server";

import { DeleteObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { refresh } from "next/cache";
import { z } from "zod";
import type { FormState } from "@/components/action-form";
import { requireFeature, requireFeaturePermission, requirePermission } from "@/lib/auth/server";
import { toE164, type CountryCode } from "@/lib/country";
import { pool, withUser } from "@/lib/db";
import { TEMPLATES } from "@/lib/email";
import { isFeature, withFeatureDependencies } from "@/lib/features";
import { Bucket, imageType, LOGO_KEY, LOGO_TYPES, s3 } from "@/lib/storage";
import { checkbox, firstIssue, optional, socialHandle, websiteUrl } from "@/lib/validation";

const timezones = Intl.supportedValuesOf("timeZone");
const currencies = Intl.supportedValuesOf("currency");

const profileSchema = z.object({
  name: z.string().trim().min(1, "Enter the salon name.").max(100),
  brandColor: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Pick a brand colour."),
  // Phone, email and address are required: the app shows the first-login setup until a salon has them (onboarding.tsx).
  phone: z.string().trim().min(1, "Enter the salon's phone number.").max(30),
  phoneCountry: z.string(),
  email: z.string().trim().toLowerCase().max(200).pipe(z.email("Enter the salon's email.")),
  address: z.string().trim().min(1, "Enter the salon's address.").max(300),
  instagram: socialHandle("instagram.com", /^[A-Za-z0-9._]{1,30}$/, "Enter an Instagram handle, e.g. @yoursalon."),
  facebook: socialHandle("facebook.com", /^([A-Za-z0-9.-]{1,100}|profile\.php\?id=\d{1,20})$/, "Enter your Facebook page, e.g. facebook.com/yoursalon."),
  tiktok: socialHandle("tiktok.com", /^[A-Za-z0-9._]{2,24}$/, "Enter a TikTok handle, e.g. @yoursalon."),
  website: websiteUrl,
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
  const phone = toE164(p.phone, (p.phoneCountry || undefined) as CountryCode | undefined);
  if (!phone) return { error: "Enter a valid phone number: pick its country, or start it with + and the country code." };

  await withUser(user.id, (c) =>
    c.query(
      `update tenants set name = $2, brand_color = $3, phone = $4, email = $5, address = $6,
              instagram = $7, facebook = $8, tiktok = $9, website = $10, about = $11, timezone = $12, currency = $13
        where id = $1`,
      [tenant.id, p.name, p.brandColor.toLowerCase(), phone, p.email, p.address, p.instagram, p.facebook, p.tiktok, p.website, p.about, p.timezone, p.currency],
    ),
  );
  refresh();
  return { ok: "Profile saved." };
}

const MAX_LOGO = 2 * 1024 * 1024; // under serverActions.bodySizeLimit (next.config.ts), with room for the form's overhead

/** Points the salon at `url` (or none) and deletes the logo it replaces, if that one was an upload. */
async function setLogo(userId: string, tenantId: string, url: string | null) {
  const old = await withUser(userId, async (c) => {
    const { rows: [t] } = await c.query("select logo_url from tenants where id = $1", [tenantId]);
    await c.query("update tenants set logo_url = $2 where id = $1", [tenantId, url]);
    return t?.logo_url as string | null;
  });
  const oldKey = old?.startsWith("/api/logo?key=") ? decodeURIComponent(old.slice(14)) : null;
  // ponytail: best effort; a failed delete leaves an orphan object, sweep logos/ if that ever matters
  if (oldKey && LOGO_KEY.test(oldKey)) await s3.send(new DeleteObjectCommand({ Bucket, Key: oldKey })).catch(() => {});
}

/** Logo upload: PNG, JPEG or WebP up to 2 MB, checked by its bytes. Stored in object storage, served by /api/logo. */
export async function saveLogo(_: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requirePermission("settings:update");
  const file = form.get("logo");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose an image to upload." };
  if (file.size > MAX_LOGO) return { error: "The logo can be at most 2 MB. Try a smaller or compressed image." };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const ext = imageType(bytes);
  if (!ext) return { error: "Upload a PNG, JPEG or WebP image." };

  const key = `logos/${tenant.id}/${crypto.randomUUID()}.${ext}`;
  await s3.send(new PutObjectCommand({ Bucket, Key: key, Body: bytes, ContentType: LOGO_TYPES[ext] }));
  await setLogo(user.id, tenant.id, `/api/logo?key=${encodeURIComponent(key)}`);
  refresh();
  return { ok: "Logo uploaded." };
}

export async function removeLogo(): Promise<FormState> {
  const { user, tenant } = await requirePermission("settings:update");
  await setLogo(user.id, tenant.id, null);
  refresh();
  return { ok: "Logo removed." };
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
  if (!days.length) return { error: "Open at least one day: customers can only book when you're open." };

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
  // 1.28 cancellation policy; blank = none
  cancelWindow: z.union([z.literal(""), z.coerce.number().int("Enter whole hours.").min(0).max(336, "The window can be at most 14 days (336 hours).")])
    .transform((v) => (v === "" ? null : v)),
  lateCancelFee: z.union([z.literal(""), z.string().trim().regex(/^\d{1,8}(\.\d{1,2})?$/, "Enter fees like 10 or 12.50.")]).transform((v) => v || null),
  noShowFee: z.union([z.literal(""), z.string().trim().regex(/^\d{1,8}(\.\d{1,2})?$/, "Enter fees like 10 or 12.50.")]).transform((v) => v || null),
  // 1.84: shown with the policy on the booking form
  bookingTerms: optional(3000),
});

export async function saveRules(_: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requirePermission("settings:update");
  const input = rulesSchema.safeParse(Object.fromEntries(form));
  if (!input.success) return { error: firstIssue(input.error) };
  const r = input.data;
  await withUser(user.id, (c) =>
    c.query(
      `update tenants set slot_interval_min = $2, min_notice_min = $3, max_advance_days = $4, buffer_min = $5,
              cancel_window_hours = $6, late_cancel_fee = $7, no_show_fee = $8, booking_terms = $9 where id = $1`,
      [tenant.id, r.slotInterval, r.minNotice, r.maxAdvance, r.buffer, r.cancelWindow, r.lateCancelFee, r.noShowFee, r.bookingTerms],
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
  try {
    await withUser(user.id, (c) =>
      c.query("insert into closures (tenant_id, date, reason) values ($1, $2, $3)", [tenant.id, input.data.date, input.data.reason]),
    );
  } catch (e) {
    if ((e as { code?: string }).code === "23505") return { error: "A closure already exists for that date." };
    throw e;
  }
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
  paper: z.enum(["80mm", "58mm", "a4"], "Pick a paper size."),
});

export async function saveReceipt(_: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requirePermission("settings:update");
  const input = receiptSchema.safeParse(Object.fromEntries(form));
  if (!input.success) return { error: firstIssue(input.error) };
  const r = input.data;
  await withUser(user.id, (c) =>
    c.query("update tenants set receipt_header = $2, receipt_footer = $3, receipt_show_logo = $4, tax_id = $5, receipt_paper = $6 where id = $1",
      [tenant.id, r.header, r.footer, r.showLogo, r.taxId, r.paper]),
  );
  refresh();
  return { ok: "Receipt saved." };
}

/** 1.44: discounts above this percent of the bill need sales:discount-over-limit. Blank = no limit. */
export async function saveDiscountLimit(_: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requireFeaturePermission("discounts", "settings:update");
  const limit = z.union([z.literal(""), z.string().trim().regex(/^\d{1,3}(\.\d{1,2})?$/).refine((v) => Number(v) <= 100)])
    .safeParse(String(form.get("limit") ?? "").trim());
  if (!limit.success) return { error: "Enter a percentage from 0 to 100, or leave it blank for no limit." };
  await withUser(user.id, (c) => c.query("update tenants set discount_limit_pct = $2 where id = $1", [tenant.id, limit.data || null]));
  refresh();
  return { ok: "Discount limit saved." };
}

// ============ 1.66 reminders and 1.69 message templates (§9) ============

/** Up to 3 reminder times, in hours before the visit, e.g. "24, 2". Blank = no reminders. */
export async function saveReminders(_: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requireFeaturePermission("email_notifications", "settings:update");
  const parts = String(form.get("hours") ?? "").split(",").map((h) => h.trim()).filter(Boolean);
  const hours = [...new Set(parts.map(Number))].sort((a, b) => b - a);
  if (parts.length > 3 || hours.some((h) => !Number.isInteger(h) || h < 1 || h > 336)) {
    return { error: "Enter up to 3 whole hours from 1 to 336, separated by commas, e.g. 24, 2." };
  }
  await withUser(user.id, (c) => c.query("update tenants set reminder_hours = $2 where id = $1", [tenant.id, hours]));
  refresh();
  return { ok: hours.length ? "Reminder times saved." : "Reminders turned off." };
}

const templateSchema = z.object({
  subject: z.string().trim().min(1, "Enter a subject.").max(200, "The subject can be at most 200 characters."),
  body: z.string().trim().min(1, "Enter the message.").max(2000, "The message can be at most 2000 characters."),
});

export async function saveTemplate(event: string, _: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requireFeaturePermission("email_notifications", "settings:update");
  if (!(event in TEMPLATES)) return { error: "Unknown message." };
  const input = templateSchema.safeParse(Object.fromEntries(form));
  if (!input.success) return { error: firstIssue(input.error) };
  await withUser(user.id, (c) => c.query(
    `insert into message_templates (tenant_id, event, channel, subject, body) values ($1, $2, 'email', $3, $4)
     on conflict (tenant_id, event, channel) do update set subject = excluded.subject, body = excluded.body`,
    [tenant.id, event, input.data.subject, input.data.body]));
  refresh();
  return { ok: "Message saved." };
}

export async function resetTemplate(event: string): Promise<FormState> {
  const { user, tenant } = await requireFeaturePermission("email_notifications", "settings:update");
  await withUser(user.id, (c) => c.query("delete from message_templates where tenant_id = $1 and event = $2 and channel = 'email'", [tenant.id, event]));
  refresh();
  return { ok: "Back to the default wording." };
}


// ============ 1.79 auto-logout, 1.80 PIN switching, 1.07 support access (§12-§13) ============

const securitySchema = z.object({
  idleLogout: z.union([z.literal(""), z.coerce.number().int("Enter whole minutes.").min(5, "At least 5 minutes.").max(720, "At most 12 hours (720 minutes).")])
    .transform((v) => (v === "" ? null : v)),
  pinSwitching: checkbox,
});

export async function saveSecurity(_: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requirePermission("settings:update");
  const input = securitySchema.safeParse(Object.fromEntries(form));
  if (!input.success) return { error: firstIssue(input.error) };
  await withUser(user.id, (c) => c.query("update tenants set idle_logout_min = $2, pin_switching = $3 where id = $1",
    [tenant.id, input.data.idleLogout, input.data.pinSwitching]));
  refresh();
  return { ok: "Security settings saved." };
}

/** Only the owner lets platform support in, for 1-14 days; each grant and revoke is in the salon's audit log. */
export async function setSupportAccess(_: FormState, form: FormData): Promise<FormState> {
  const { user, tenant, role } = await requireFeature("support_access");
  if (!role.isOwner) return { error: "Only the owner can let support in." };
  const days = z.coerce.number().int().min(0).max(14).safeParse(form.get("days"));
  if (!days.success) return { error: "Pick how long." };
  await withUser(user.id, (c) => c.query(
    "update tenants set support_access_until = case when $2 > 0 then now() + make_interval(days => $2) end where id = $1",
    [tenant.id, days.data]));
  await pool.query(
    "insert into audit_log (tenant_id, actor, action, entity, entity_id, label) values ($1, $2, $3, 'tenant', $1, $4)",
    [tenant.id, user.id, days.data ? "support.access_granted" : "support.access_revoked", days.data ? `${days.data} day${days.data === 1 ? "" : "s"}` : null]);
  refresh();
  return { ok: days.data ? `Support can open your salon for ${days.data} day${days.data === 1 ? "" : "s"}.` : "Support access ended." };
}

/** Salon Owner or any role with `features:manage`: opt out of (or re-enable) features entitled by the platform. */
export async function saveTenantFeatures(_: FormState, form: FormData): Promise<FormState> {
  const { user, tenant, entitledFeatures } = await requirePermission("features:manage");
  const entitledSet = new Set(entitledFeatures);
  const requested = form.getAll("feature").map(String).filter(isFeature).filter((f) => entitledSet.has(f));
  const enabled = new Set(withFeatureDependencies(requested).filter((f) => entitledSet.has(f)));
  const disabledFeatures = entitledFeatures.filter((f) => !enabled.has(f));
  await withUser(user.id, (c) =>
    c.query("update tenants set disabled_features = $2 where id = $1", [tenant.id, disabledFeatures]),
  );
  refresh();
  return {
    ok: disabledFeatures.length
      ? `Saved (${enabled.size} enabled, ${disabledFeatures.length} turned off).`
      : `Saved (all ${enabled.size} entitled features enabled).`,
  };
}
