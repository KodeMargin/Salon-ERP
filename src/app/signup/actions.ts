"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import type { FormState } from "@/components/action-form";
import { getPlatformSettings, insertTenant, logAdmin } from "@/lib/admin";
import { auth } from "@/lib/auth/server";
import { pool, transaction } from "@/lib/db";
import { firstIssue } from "@/lib/validation";

const signup = z.object({
  name: z.string().trim().min(1, "Enter your name.").max(100),
  email: z.string().trim().toLowerCase().pipe(z.email("Enter a valid email.")),
  password: z.string().min(8, "Your password needs at least 8 characters.").max(128),
  salon: z.string().trim().min(1, "Enter your salon's name.").max(100),
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9-]{3,40}$/, "Booking link: 3-40 lowercase letters, digits or dashes."),
  timezone: z.string(),
  website: z.literal(""), // honeypot
});

/**
 * 1.02: anyone starts a salon on a trial. Creates (or, on a retry, signs in to) the account, then the salon with
 * them as Owner, then goes to the setup wizard. The Vercel firewall rate-limits this like /book.
 */
export async function signUp(_: FormState, form: FormData): Promise<FormState> {
  const settings = await getPlatformSettings();
  if (!settings.signup_open) return { error: "Sign-up is closed. Contact us to open a salon." };
  const input = signup.safeParse(Object.fromEntries(form));
  if (!input.success) return { error: input.error.issues[0].path[0] === "website" ? "Something went wrong." : firstIssue(input.error) };
  const v = input.data;
  const { rows: [taken] } = await pool.query("select 1 from tenants where slug = $1", [v.slug]);
  if (taken) return { error: "That booking link is taken. Try another." };

  let res = await auth.signUp.email({ email: v.email, password: v.password, name: v.name });
  // Same as invites: a retry after a failed salon insert finds the account already made.
  if (res.error && /exist/i.test(res.error.message ?? "")) res = await auth.signIn.email({ email: v.email, password: v.password });
  if (res.error || !res.data) return { error: res.error?.code === "invalid_credentials" ? "An account with this email exists. Sign in, or use another email." : res.error?.message ?? "Couldn't create your account." };
  const user = res.data.user;
  const { rows: [member] } = await pool.query("select 1 from tenant_members where user_id = $1", [user.id]);
  if (member) redirect("/app"); // already has a salon: don't make a second

  let tenantId: string;
  try {
    tenantId = await transaction(async (c) => {
      const id = await insertTenant(c, {
        slug: v.slug, name: v.salon, currency: settings.default_currency,
        timezone: Intl.supportedValuesOf("timeZone").includes(v.timezone) ? v.timezone : settings.default_timezone,
      });
      await c.query(
        "insert into tenant_members (tenant_id, user_id, role_id) select $1, $2, id from roles where tenant_id = $1 and is_owner", [id, user.id]);
      return id;
    });
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === "23505") return { error: "That booking link is taken. Try another." };
    if (code === "23514") return { error: "That booking link is reserved. Pick another." };
    throw e;
  }
  await logAdmin({ id: user.id, email: v.email }, "salon.signed_up", { tenantId, targetUserId: user.id });
  redirect("/app/setup?step=services"); // details and hours first: the app asks for them until they are set (onboarding.tsx)
}
