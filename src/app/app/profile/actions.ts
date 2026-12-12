"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import type { FormState } from "@/components/action-form";
import { getTenantContext } from "@/lib/auth/server";
import { toE164, type CountryCode } from "@/lib/country";
import { withUser } from "@/lib/db";
import { dropPhoto, storePhoto } from "@/lib/storage";
import { experienceYears, firstIssue, optional } from "@/lib/validation";

/** Your own photo: the staff profile's (booking page) if you have one, else your login's. set_my_photo() is in 020. */
async function setPhoto(url: string | null) {
  const { user, tenant } = await getTenantContext();
  const old = await withUser(user.id, async (c) => (await c.query<{ old: string | null }>("select set_my_photo($1, $2) old", [tenant.id, url])).rows[0].old);
  await dropPhoto(old);
  refresh();
}

export async function saveMyPhoto(_: FormState, form: FormData): Promise<FormState> {
  const { tenant } = await getTenantContext();
  const stored = await storePhoto(tenant.id, form.get("image"));
  if ("error" in stored) return stored;
  await setPhoto(stored.url);
  return { ok: "Photo updated." };
}

export async function removeMyPhoto() {
  await setPhoto(null);
}

const profileSchema = z.object({
  name: z.string().trim().min(1, "Enter your name.").max(100),
  bio: optional(1000),
  phone: z.string().trim().max(30).default(""),
  phoneCountry: z.string().max(2).default(""),
  experience: experienceYears,
});

/** The name, bio, years of experience and phone of your staff profile: what customers see on the booking page (phone: the salon's eyes only). */
export async function saveMyProfile(_: FormState, form: FormData): Promise<FormState> {
  const { user, tenant, staffId } = await getTenantContext();
  if (!staffId) return { error: "Your login isn’t linked to a staff profile. Ask your manager to link it on the Team page." };
  const input = profileSchema.safeParse(Object.fromEntries(form));
  if (!input.success) return { error: firstIssue(input.error) };
  const p = input.data;
  const phone = p.phone ? toE164(p.phone, (p.phoneCountry || undefined) as CountryCode | undefined) : null;
  if (p.phone && !phone) return { error: "Enter a valid phone number: pick its country, or start it with + and the country code." };
  await withUser(user.id, (c) => c.query("select set_my_profile($1, $2, $3, $4, $5)", [tenant.id, p.name, p.bio, phone, p.experience]));
  refresh();
  return { ok: "Profile saved." };
}
