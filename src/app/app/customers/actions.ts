"use server";

import { DeleteObjectCommand } from "@aws-sdk/client-s3";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { FormState } from "@/components/action-form";
import { requireFeature, requireFeaturePermission } from "@/lib/auth/server";
import { newManageToken, tokenMatches } from "@/lib/booking";
import { toE164, type CountryCode } from "@/lib/country";
import { DETAILS_TOKEN, linkExpired } from "@/lib/customer-details";
import { pool, withUser } from "@/lib/db";
import { appUrl, detailsRequest, send } from "@/lib/email";
import { Bucket, s3 } from "@/lib/storage";
import { firstIssue, optional, optionalEmail } from "@/lib/validation";
import { ALERTS } from "../bookings/status";

const unknown = { error: "Unknown customer." };

const createSchema = z.object({
  name: z.string().trim().min(1, "Enter the customer's name.").max(100),
  email: optionalEmail,
  phone: z.string().trim().max(30).default(""),
  phoneCountry: z.string().max(2).default(""),
  notes: optional(2000),
});

export async function createCustomer(_: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requireFeaturePermission("customers", "customers:update");
  const input = createSchema.safeParse(Object.fromEntries(form));
  if (!input.success) return { error: firstIssue(input.error) };
  const d = input.data;
  const phone = d.phone ? toE164(d.phone, (d.phoneCountry || undefined) as CountryCode | undefined) : null;
  if (d.phone && !phone) return { error: "Enter a valid phone number: pick its country, or start it with + and the country code." };
  let id: string;
  try {
    id = await withUser(user.id, async (c) => {
      const { rows: [row] } = await c.query<{ id: string }>(
        `insert into customers (tenant_id, name, email, phone, notes)
         values ($1, $2, $3, $4, seal($5)) returning id`,
        [tenant.id, d.name, d.email, phone, d.notes],
      );
      return row.id;
    });
  } catch (e) {
    if ((e as { code?: string }).code === "23505") return { error: "A customer with that email already exists." };
    throw e;
  }
  redirect(`/app/customers/${id}`);
}

export async function saveCustomerNotes(id: string, _: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requireFeaturePermission("customers", "customers:update");
  if (!z.uuid().safeParse(id).success) return unknown;
  const notes = optional(2000).safeParse(form.get("notes") ?? "");
  if (!notes.success) return { error: "Notes can be at most 2000 characters." };
  await withUser(user.id, (c) => c.query("update customers set notes = seal($3) where tenant_id = $1 and id = $2", [tenant.id, id, notes.data]));
  refresh();
  return { ok: "Notes saved." };
}

/** 1.27: the standard alerts ticked, plus custom ones separated by commas. */
export async function saveAlerts(id: string, _: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requireFeaturePermission("customers", "customers:update");
  if (!z.uuid().safeParse(id).success) return unknown;
  const custom = String(form.get("custom") ?? "").split(",").map((a) => a.trim()).filter(Boolean);
  const alerts = [...new Set([...form.getAll("alert").map(String).filter((a) => ALERTS.includes(a)), ...custom])];
  if (alerts.length > 10 || alerts.some((a) => a.length > 40)) return { error: "At most 10 alerts of up to 40 characters each." };
  await withUser(user.id, (c) => c.query("update customers set alerts = $3 where tenant_id = $1 and id = $2", [tenant.id, id, alerts]));
  refresh();
  return { ok: "Alerts saved." };
}

/**
 * Deletes a customer photo from storage. Not exported: every export of a "use server" file is callable from the browser.
 * ponytail: best effort; a failed delete leaves an orphan object under customers/.
 */
async function deletePhoto(key: string | null | undefined) {
  if (key) await s3.send(new DeleteObjectCommand({ Bucket, Key: key })).catch(() => {});
}

/**
 * FR-47 GDPR erasure. bookings.customer_id is not null, so the customer row stays as "Deleted customer" with every
 * personal field cleared, plus the free-text notes on their appointments, their manage links, formulas, marketing consent,
 * photo and their address in the message log. Visit history stays as numbers.
 */
export async function anonymiseCustomer(id: string, _: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requireFeaturePermission("customers", "customers:delete");
  if (!z.uuid().safeParse(id).success) return unknown;
  if (form.get("confirm") !== "yes") return { error: "Tick the box to confirm. This can't be undone." };
  const old = await withUser(user.id, async (c) => {
    const { rows: [old] } = await c.query("select email, phone, photo_key from customers where tenant_id = $1 and id = $2", [tenant.id, id]);
    await c.query(
      `update customers set name = 'Deleted customer', email = null, phone = null, notes = null, alerts = '{}', tags = '{}',
              birthday = null, gender = null, source = null, photo_key = null, preferred_staff_id = null, drink = null,
              sensitivities = null, allergies = null, details_token_hash = null, details_requested_at = null, details_submitted_at = null, details_consent_at = null, anonymised_at = now()
        where tenant_id = $1 and id = $2`, [tenant.id, id]);
    await c.query(
      "update appointments set customer_note = null, internal_note = null, manage_token_hash = null where tenant_id = $1 and customer_id = $2",
      [tenant.id, id]);
    await c.query("delete from client_formulas where tenant_id = $1 and customer_id = $2", [tenant.id, id]);
    await c.query("delete from customer_consents where tenant_id = $1 and customer_id = $2", [tenant.id, id]);
    return old;
  });
  // messages isn't granted to app_user (006_schema_decisions.sql), so this runs as the owner role, scoped to the salon.
  if (old) await pool.query("update messages set recipient = 'erased' where tenant_id = $1 and recipient = any($2)",
    [tenant.id, [old.email, old.phone].filter(Boolean)]);
  await deletePhoto(old?.photo_key);
  redirect("/app/customers");
}

const date = z.union([z.literal(""), z.iso.date("Enter the birthday as a date.")]).transform((v) => v || null);
const profileSchema = z.object({
  name: z.string().trim().min(1, "Enter the customer's name.").max(100),
  email: optionalEmail,
  phone: z.string().trim().max(30).default(""),
  phoneCountry: z.string().max(2).default(""),
  birthday: date,
  gender: optional(30),
  source: optional(60),
  tags: z.string().max(700).transform((v) => [...new Set(v.split(",").map((t) => t.trim()).filter(Boolean))])
    .refine((t) => t.length <= 20 && t.every((x) => x.length <= 30), "At most 20 tags of up to 30 characters each."),
  preferredStaff: z.union([z.literal(""), z.uuid()]).transform((v) => v || null),
  drink: optional(100),
  sensitivities: optional(500),
  allergies: optional(300),
});

/**
 * 1.35, 1.37: contact details, profile fields and preferences. Allergies feed the "Allergy" alert (1.27): set it when
 * there are any, clear it when they're removed.
 */
export async function saveProfile(id: string, _: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requireFeaturePermission("customers", "customers:update");
  if (!z.uuid().safeParse(id).success) return unknown;
  const input = profileSchema.safeParse(Object.fromEntries(form));
  if (!input.success) return { error: firstIssue(input.error) };
  const p = input.data;
  const phone = p.phone ? toE164(p.phone, (p.phoneCountry || undefined) as CountryCode | undefined) : null;
  if (p.phone && !phone) return { error: "Enter a valid phone number: pick its country, or start it with + and the country code." };
  try {
    await withUser(user.id, (c) => c.query(
      `update customers set name = $3, email = $4, phone = $5,
              birthday = $6, gender = $7, source = $8, tags = $9, preferred_staff_id = $10, drink = $11,
              sensitivities = seal($12), allergies = seal($13),
              alerts = case when $13::text is null then array_remove(alerts, 'Allergy')
                            when 'Allergy' = any(alerts) or cardinality(alerts) >= 10 then alerts
                            else 'Allergy'::text || alerts end
        where tenant_id = $1 and id = $2`,
      [tenant.id, id, p.name, p.email, phone, p.birthday, p.gender, p.source, p.tags, p.preferredStaff, p.drink, p.sensitivities, p.allergies]));
  } catch (e) {
    const err = e as { code?: string; constraint?: string };
    if (err.code === "23505" && err.constraint === "customers_tenant_email") {
      return { error: "Another customer already has that email address." };
    }
    throw e;
  }
  refresh();
  return { ok: "Profile saved." };
}

export type DetailsLinkState = { link?: string; error?: string; ok?: string };

/**
 * 023: a new link for the customer to fill in their own details (src/app/[slug]/(site)/details). The previous link stops
 * working. Only the hash is stored, so the link is shown now and never again; the desk makes a new one if it's lost.
 * With `email`, it's also sent to the customer's email address.
 */
export async function createDetailsLink(id: string, email: boolean): Promise<DetailsLinkState> {
  const { user, tenant } = await requireFeaturePermission("customer_self_update", "customers:update");
  if (!z.uuid().safeParse(id).success) return unknown;
  const { token, hash } = newManageToken();
  const c = await withUser(user.id, async (db) => (await db.query(
    `update customers set details_token_hash = $3, details_requested_at = now()
      where tenant_id = $1 and id = $2 and anonymised_at is null returning name, email`, [tenant.id, id, hash])).rows[0]);
  if (!c) return unknown;
  const link = `${appUrl()}/${tenant.slug}/details/${token}`;
  refresh();
  return email ? { link, ...await emailLink(tenant, c, link) } : { link };
}

/** Emails the link already on screen. The token must still be this customer's current one (constant-time check). */
export async function emailDetailsLink(id: string, link: string): Promise<DetailsLinkState> {
  const { user, tenant } = await requireFeaturePermission("customer_self_update", "customers:update");
  const token = link.split("/").pop() ?? "";
  if (!z.uuid().safeParse(id).success || !DETAILS_TOKEN.test(token)) return unknown;
  const c = await withUser(user.id, async (db) => (await db.query(
    "select name, email, details_token_hash, details_requested_at from customers where tenant_id = $1 and id = $2 and anonymised_at is null", [tenant.id, id])).rows[0]);
  if (!c || !tokenMatches(token, c.details_token_hash) || linkExpired(c.details_requested_at)) return { error: "This link has been replaced or used. Make a new one." };
  return emailLink(tenant, c, `${appUrl()}/${tenant.slug}/details/${token}`);
}

/** Not exported: every export of a "use server" file is callable from the browser. */
async function emailLink(tenant: { id: string; name: string }, c: { name: string; email: string | null }, link: string): Promise<DetailsLinkState> {
  if (!c.email) return { error: "This customer has no email address. Send the link another way." };
  const { rows: [t] } = await pool.query("select email from tenants where id = $1", [tenant.id]);
  const sent = await send(pool, "email", { id: tenant.id, name: tenant.name, email: t?.email ?? null }, detailsRequest(c.email, c.name, tenant.name, link));
  return sent ? { ok: `Emailed to ${c.email}.` } : { error: "The email couldn't be sent. Copy the link and send it another way." };
}

const CHANNELS = ["email", "sms", "whatsapp"];

/** 1.41: marketing opt-ins per channel. A new tick is recorded as given at the desk now; an untick withdraws it. */
export async function saveConsents(id: string, _: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requireFeaturePermission("customers", "customers:update");
  if (!z.uuid().safeParse(id).success) return unknown;
  const on = CHANNELS.filter((c) => form.getAll("channel").includes(c));
  await withUser(user.id, async (c) => {
    await c.query("delete from customer_consents where tenant_id = $1 and customer_id = $2 and not (channel = any($3))", [tenant.id, id, on]);
    await c.query(
      `insert into customer_consents (tenant_id, customer_id, channel, source) select $1, $2, unnest($3::text[]), 'desk'
       on conflict do nothing`, [tenant.id, id, on]);
  });
  refresh();
  return { ok: "Marketing consent saved." };
}

const formulaSchema = z.object({
  product: z.string().trim().min(1, "Enter the colour or product.").max(200),
  ratio: optional(50),
  developer: optional(50),
  processing: z.union([z.literal(""), z.coerce.number().int("Enter whole minutes.").min(0).max(600, "At most 600 minutes.")])
    .transform((v) => (v === "" ? null : v)),
  notes: optional(1000),
  staffId: z.union([z.literal(""), z.uuid()]).optional().transform((v) => v || null),
  appointmentId: z.union([z.literal(""), z.uuid()]).optional().transform((v) => v || null),
});

/**
 * 1.38: a formula record. With customers:update, for any staff member; otherwise (RLS) only under your own staff profile,
 * for a customer you can see. staffId and appointmentId come from the form (profile) or are fixed by the booking drawer.
 */
export async function addFormula(customerId: string, fixed: { staffId?: string; appointmentId?: string } | null, _: FormState, form: FormData): Promise<FormState> {
  const { user, tenant, can, staffId } = await requireFeature("customer_formulas");
  if (!z.uuid().safeParse(customerId).success) return unknown;
  const input = formulaSchema.safeParse({ ...Object.fromEntries(form), ...fixed });
  if (!input.success) return { error: firstIssue(input.error) };
  const f = input.data;
  const staff = can("customers:update") ? f.staffId : staffId;
  if (!staff && !can("customers:update")) return { error: "Only staff with a staff profile, or who can edit customers, can record formulas." };
  try {
    await withUser(user.id, (c) => c.query(
      `insert into client_formulas (tenant_id, customer_id, appointment_id, staff_id, product, ratio, developer, processing_min, notes)
       values ($1, $2, $3, $4, $5, $6, $7, $8, seal($9))`,
      [tenant.id, customerId, f.appointmentId, staff, f.product, f.ratio, f.developer, f.processing, f.notes]));
  } catch (e) {
    if ((e as { code?: string }).code === "42501") return { error: "You can't record a formula for this customer." };
    throw e;
  }
  refresh();
  return { ok: "Formula saved." };
}

export async function deleteFormula(id: string) {
  const { user, tenant } = await requireFeaturePermission("customer_formulas", "customers:update");
  if (!z.uuid().safeParse(id).success) return;
  await withUser(user.id, (c) => c.query("delete from client_formulas where tenant_id = $1 and id = $2", [tenant.id, id]));
  refresh();
}

/**
 * 1.40: merges two profiles of the same person. `other` is a suggested duplicate's id or a pasted profile link;
 * `keep` says which survives. Everything moves in one transaction (merge_customers, 012), and the merge is in the audit log.
 */
export async function mergeCustomers(id: string, _: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requireFeaturePermission("customers", "customers:delete");
  const other = String(form.get("other") || form.get("link") || "").match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i)?.[0];
  if (!z.uuid().safeParse(id).success || !other) return { error: "Pick the duplicate, or paste the link to its profile." };
  if (other === id) return { error: "That's this profile. Pick the other one." };
  if (form.get("confirm") !== "yes") return { error: "Tick the box to confirm. A merge can't be undone." };
  const [keep, dup] = form.get("keep") === "other" ? [other, id] : [id, other];
  try {
    const orphan = await withUser(user.id, async (c) =>
      (await c.query("select merge_customers($1, $2, $3) photo", [tenant.id, keep, dup])).rows[0].photo as string | null);
    await deletePhoto(orphan);
  } catch (e) {
    if ((e as { code?: string }).code === "22023") return { error: "One of the profiles doesn't exist or was already deleted." };
    throw e;
  }
  redirect(`/app/customers/${keep}`);
}
