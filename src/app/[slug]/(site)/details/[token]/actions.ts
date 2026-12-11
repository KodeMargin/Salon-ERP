"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import type { FormState } from "@/components/action-form";
import { toE164, type CountryCode } from "@/lib/country";
import { GENDERS, MARKETING_CHANNELS, SOURCES } from "@/lib/customer-details";
import { transaction } from "@/lib/db";
import { getPublicTenant, hasPublicFeature } from "../../../data";
import { findDetailsCustomer } from "./find-details";

const INVALID = { error: "This link is no longer valid. Ask the salon to send you a new one." };
const text = (max: number, what: string) => z.string().trim().max(max, `${what} can be at most ${max} characters.`).transform((s) => s || null);
const oneOf = (list: string[]) => z.string().refine((v) => v === "" || list.includes(v), "Pick one from the list.").transform((v) => v || null);

const schema = z.object({
  name: z.string().trim().min(1, "Enter your name.").max(100, "Your name can be at most 100 characters."),
  email: z.string().trim().toLowerCase().max(200).pipe(z.union([z.literal(""), z.email("Check your email address.")])).transform((v) => v || null),
  phoneCountry: z.string().max(2),
  phone: z.string().trim().max(30),
  birthday: z.union([z.literal(""), z.iso.date("Enter your birthday as a date.")])
    .refine((v) => v === "" || (v >= "1900-01-01" && v <= new Date().toISOString().slice(0, 10)), "Check your birthday.")
    .transform((v) => v || null),
  gender: oneOf(GENDERS),
  source: oneOf(SOURCES),
  preferredStaff: z.union([z.literal(""), z.uuid()]).transform((v) => v || null),
  drink: text(100, "Drink"),
  allergies: text(300, "Allergies"),
  sensitivities: text(500, "Sensitivities"),
});

/**
 * 023: the customer's own details, from the link the salon sent. Updates their profile like the desk's "Save profile"
 * (allergies set or clear the Allergy alert), records their marketing choices, uses up the link and tells the desk.
 */
export async function submitDetails(slug: string, token: string, _: FormState, form: FormData): Promise<FormState> {
  const t = await getPublicTenant(slug);
  if (!t || !hasPublicFeature(t, "customer_self_update")) return INVALID;
  if (form.get("website")) redirect(`/${slug}/details/${token}?done=1`); // honeypot: bots get the thank-you page
  if (form.get("dataConsent") !== "yes") return { error: "Please tick the consent box to confirm the salon can store your details." };
  const fields = Object.fromEntries(Object.keys(schema.shape).map((k) => [k, String(form.get(k) ?? "")]));
  const input = schema.safeParse(fields);
  if (!input.success) return { error: input.error.issues[0].message };
  const d = input.data;
  const phone = d.phone ? toE164(d.phone, (d.phoneCountry || undefined) as CountryCode | undefined) : null;
  if (d.phone && !phone) return { error: "Check your phone number and country code." };
  if (!phone && !d.email) return { error: "Enter a phone number or an email address, so the salon can reach you." };
  const consent = MARKETING_CHANNELS.map(([c]) => c).filter((c) => form.getAll("consent").includes(c));

  try {
    const ok = await transaction(async (db) => {
      const c = await findDetailsCustomer(db, t.id, token, true);
      if (!c) return false;
      const { rows: [staff] } = d.preferredStaff
        ? await db.query("select id from staff where tenant_id = $1 and id = $2 and is_active", [t.id, d.preferredStaff])
        : { rows: [] };
      await db.query(
        `update customers set name = $3, email = $4, phone = $5, birthday = $6, gender = $7, source = $8, preferred_staff_id = $9,
                drink = $10, allergies = seal($11), sensitivities = seal($12),
                alerts = case when $11::text is null then array_remove(alerts, 'Allergy')
                              when 'Allergy' = any(alerts) or cardinality(alerts) >= 10 then alerts
                              else 'Allergy'::text || alerts end,
                details_token_hash = null, details_submitted_at = now(), details_consent_at = now()
          where tenant_id = $1 and id = $2`,
        [t.id, c.id, d.name, d.email, phone, d.birthday, d.gender, d.source, staff?.id ?? null, d.drink, d.allergies, d.sensitivities]);
      await db.query("delete from customer_consents where tenant_id = $1 and customer_id = $2 and not (channel = any($3))", [t.id, c.id, consent]);
      await db.query(
        `insert into customer_consents (tenant_id, customer_id, channel, source) select $1, $2, unnest($3::text[]), 'details_form'
         on conflict do nothing`, [t.id, c.id, consent]);
      // No personal data in notifications (015): the link opens the profile.
      await db.query("select notify($1, 'customers:view', 'customer_details', 'A customer filled in their details', $2)",
        [t.id, `/app/customers/${c.id}`]);
      return true;
    });
    if (!ok) return INVALID;
  } catch (e) {
    const err = e as { code?: string; constraint?: string };
    if (err.code === "23505" && err.constraint === "customers_tenant_email")
      return { error: `That email address is already on another profile at ${t.name}. Use a different one, or contact the salon.` };
    if (err.code === "23505" && err.constraint === "customers_tenant_phone")
      return { error: `That phone number is already on another profile at ${t.name}. Use a different one, or contact the salon.` };
    throw e;
  }
  redirect(`/${slug}/details/${token}?done=1`);
}
