"use server";

import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import type { FormState } from "@/components/action-form";
import { localDate, plansAt } from "@/lib/availability";
import { findOrCreateCustomer, insertAppointment, loadAvailability, newManageToken, notify, resolveVisit, SLOT_TAKEN } from "@/lib/booking";
import { toE164, type CountryCode } from "@/lib/country";
import { pool, transaction } from "@/lib/db";
import { firstIssue, optional } from "@/lib/validation";
import { getPublicTenant, isOpen } from "../../data";

const details = z.object({
  name: z.string().trim().min(1, "Enter your name.").max(100),
  email: z.string().trim().toLowerCase().max(200).pipe(z.email("Enter a valid email.")),
  phone: z.string().trim().min(1, "Enter your phone number.").max(30),
  phoneCountry: z.string().max(2),
  note: optional(500),
  website: z.string().max(0, "Something went wrong. Please try again."), // honeypot: hidden, people leave it empty
});
const choice = z.object({
  services: z.array(z.uuid()).max(6),
  addons: z.array(z.uuid()).max(20),
  bundle: z.uuid().nullable(),
  staff: z.array(z.union([z.literal("any"), z.uuid()])).min(1).max(6),
  slot: z.iso.datetime(),
});
const TAKEN = new Error(SLOT_TAKEN);

/** FR-30/31: re-check the exact slot, match or create the customer, insert; the DB constraints have the last word. */
export async function book(slug: string, base: string, picked: z.input<typeof choice>, _: FormState, form: FormData): Promise<FormState> {
  const t = await getPublicTenant(slug);
  if (!t || !isOpen(t)) return { error: "Online booking is unavailable right now." };
  const c = choice.safeParse(picked);
  // base is bound by the page, but bound args come from the client: only the two known shapes.
  if (!c.success || (base !== `/${slug}` && base !== `/${slug}/embed`)) return { error: "Pick a service, staff member and time again." };
  const input = details.safeParse(Object.fromEntries(form));
  if (!input.success) return { error: firstIssue(input.error) };
  const d = input.data;
  const phone = toE164(d.phone, (d.phoneCountry || undefined) as CountryCode | undefined);
  if (!phone) return { error: "Enter a valid phone number: pick its country, or start it with + and the country code." };

  const start = new Date(c.data.slot);
  const token = newManageToken();
  let booked;
  try {
    booked = await transaction(async (db) => {
      const visit = await resolveVisit(db, t.id, c.data);
      if (!visit || visit.mains.length !== c.data.staff.length) throw TAKEN;
      const a = await loadAvailability(db, t, visit.lines, localDate(start, t.timezone));
      const plans = a ? plansAt(a.input, start) : [];
      if (!a || !plans.length) throw TAKEN;
      const customerId = await findOrCreateCustomer(db, t.id, { name: d.name, email: d.email, phone }, false);
      // 1.41: opt-ins ticked on the form, recorded once (an earlier opt-in keeps its date). Unticked withdraws nothing.
      const consent = ["email", "sms", "whatsapp"].filter((ch) => form.getAll("consent").includes(ch));
      if (consent.length) await db.query(
        `insert into customer_consents (tenant_id, customer_id, channel, source, given_by)
         select $1, $2, unnest($3::text[]), 'online_booking', null on conflict do nothing`, [t.id, customerId, consent]);
      const b = await insertAppointment(db, { tenantId: t.id, customerId, source: "online", note: d.note, tokenHash: token.hash }, visit.lines, plans, a.priceOf);
      if (!b) throw TAKEN; // rolls back the new customer too
      return b;
    });
  } catch (e) {
    if (e === TAKEN) return { error: SLOT_TAKEN };
    if ((e as { code?: string }).code === "PL001") return { error: "Online booking is full for this month. Please call the salon to book." };
    throw e;
  }
  after(() => notify(pool, t.id, booked.id, "created", token.token));
  redirect(`${base}/booking/${booked.id}?t=${token.token}&new=1`);
}
