"use server";

import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import type { FormState } from "@/components/action-form";
import { localDate } from "@/lib/availability";
import { candidatesAt, findOrCreateCustomer, insertBooking, loadAvailability, newManageToken, notify, SLOT_TAKEN } from "@/lib/booking";
import { toE164, type CountryCode } from "@/lib/country";
import { pool, transaction } from "@/lib/db";
import { firstIssue, optional } from "@/lib/validation";
import { getPublicTenant, isOpen } from "../data";

const details = z.object({
  name: z.string().trim().min(1, "Enter your name.").max(100),
  email: z.string().trim().toLowerCase().max(200).pipe(z.email("Enter a valid email.")),
  phone: z.string().trim().min(1, "Enter your phone number.").max(30),
  phoneCountry: z.string().max(2),
  note: optional(500),
  website: z.string().max(0, "Something went wrong. Please try again."), // honeypot: hidden, people leave it empty
});
const choice = z.object({ service: z.uuid(), staff: z.union([z.literal("any"), z.uuid()]), slot: z.iso.datetime() });
const TAKEN = new Error(SLOT_TAKEN);

/** FR-30/31: re-check the exact slot, match or create the customer, insert; the DB constraint has the last word. */
export async function book(slug: string, picked: { service: string; staff: string; slot: string }, _: FormState, form: FormData): Promise<FormState> {
  const t = await getPublicTenant(slug);
  if (!t || !isOpen(t)) return { error: "Online booking is unavailable right now." };
  const c = choice.safeParse(picked);
  if (!c.success) return { error: "Pick a service, staff member and time again." };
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
      const a = await loadAvailability(db, t, c.data.service, c.data.staff === "any" ? null : c.data.staff, localDate(start, t.timezone));
      if (!a?.service.is_active) throw TAKEN;
      const candidates = candidatesAt(a.input, start);
      if (!candidates.length) throw TAKEN;
      const customerId = await findOrCreateCustomer(db, t.id, { name: d.name, email: d.email, phone }, false);
      const b = await insertBooking(db, {
        tenantId: t.id, customerId, serviceId: a.service.id, start, durationMin: a.service.duration_min,
        price: a.service.price, source: "online", note: d.note, tokenHash: token.hash,
      }, candidates);
      if (!b) throw TAKEN; // rolls back the new customer too
      return b;
    });
  } catch (e) {
    if (e === TAKEN) return { error: SLOT_TAKEN };
    throw e;
  }
  after(() => notify(pool, t.id, booked.id, "created", token.token));
  redirect(`/${slug}/booking/${booked.id}?t=${token.token}&new=1`);
}
