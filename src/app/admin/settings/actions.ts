"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import type { FormState } from "@/components/action-form";
import { logAdmin } from "@/lib/admin";
import { requireAdmin } from "@/lib/auth/server";
import { pool } from "@/lib/db";
import { ALL_FEATURES, isFeature, withFeatureDependencies } from "@/lib/features";
import { checkbox, firstIssue, httpsUrl, optionalEmail } from "@/lib/validation";

const fee = z.coerce.number().min(0, "Fees can't be negative.").max(1_000_000);
const settings = z.object({
  platformName: z.string().trim().min(1, "Enter the platform name.").max(60),
  supportEmail: optionalEmail,
  billingCurrency: z.string().refine((c) => Intl.supportedValuesOf("currency").includes(c), "Pick a billing currency."),
  defaultMonthlyFee: fee,
  defaultSetupFee: fee,
  trialDays: z.coerce.number().int().min(0, "0-365 days.").max(365, "0-365 days."),
  defaultTimezone: z.string().refine((tz) => Intl.supportedValuesOf("timeZone").includes(tz), "Pick a time zone."),
  defaultCurrency: z.string().refine((c) => Intl.supportedValuesOf("currency").includes(c), "Pick a currency."),
  helpUrl: httpsUrl("The help centre must be an https:// link."),
  signupOpen: checkbox,
  require2fa: checkbox,
  defaultPlanId: z.union([z.literal(""), z.uuid()]).transform((v) => v || null),
});

export async function saveSettings(_: FormState, form: FormData): Promise<FormState> {
  const me = await requireAdmin();
  const input = settings.safeParse(Object.fromEntries(form));
  if (!input.success) return { error: firstIssue(input.error) };
  const s = input.data;
  await pool.query(
    `update platform_settings set platform_name = $1, support_email = $2, billing_currency = $3, default_monthly_fee = $4,
            default_setup_fee = $5, trial_days = $6, default_timezone = $7, default_currency = $8, help_url = $9, signup_open = $10,
            require_2fa = $11, default_plan_id = $12, updated_at = now()`,
    [s.platformName, s.supportEmail || null, s.billingCurrency, s.defaultMonthlyFee, s.defaultSetupFee, s.trialDays, s.defaultTimezone, s.defaultCurrency,
     s.helpUrl, s.signupOpen, s.require2fa, s.defaultPlanId]);
  await logAdmin(me, "settings.updated");
  refresh();
  return { ok: "Settings saved." };
}

/** Platform-wide kill-switch: any unchecked feature is disabled across every salon. */
export async function savePlatformFeatures(_: FormState, form: FormData): Promise<FormState> {
  const me = await requireAdmin();
  const enabled = new Set(withFeatureDependencies(form.getAll("feature").map(String).filter(isFeature)));
  const disabled = ALL_FEATURES.filter((f) => !enabled.has(f));
  await pool.query("update platform_settings set disabled_features = $1, updated_at = now()", [disabled]);
  await logAdmin(me, "platform.features_changed", {
    detail: disabled.length ? `Disabled globally: ${disabled.join(", ")}` : "All features enabled globally",
  });
  refresh();
  return { ok: disabled.length ? `Saved (${disabled.length} disabled platform-wide).` : "All features enabled platform-wide." };
}
