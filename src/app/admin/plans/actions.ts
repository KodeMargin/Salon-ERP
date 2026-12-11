"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import type { FormState } from "@/components/action-form";
import { logAdmin } from "@/lib/admin";
import { requireAdmin } from "@/lib/auth/server";
import { pool } from "@/lib/db";
import { isFeature, withFeatureDependencies } from "@/lib/features";
import { checkbox, firstIssue } from "@/lib/validation";

const limit = z.union([z.literal(""), z.coerce.number().int("Whole numbers.").min(1, "At least 1, or blank for no limit.").max(1_000_000)])
  .transform((v) => (v === "" ? null : v));
const plan = z.object({
  name: z.string().trim().min(1, "Enter the plan's name.").max(50),
  monthlyFee: z.coerce.number().min(0, "The fee can't be negative.").max(1_000_000),
  maxStaff: limit,
  maxBookings: limit,
  smsCredits: z.coerce.number().int().min(0).max(1_000_000),
  isActive: checkbox,
});

/** 1.06: a plan's fee and limits. Changing a plan changes every salon on it; the fee only for salons that move onto it. */
export async function savePlan(id: string | null, _: FormState, form: FormData): Promise<FormState> {
  const me = await requireAdmin();
  const input = plan.safeParse(Object.fromEntries(form));
  if (!input.success) return { error: firstIssue(input.error) };
  if (id && !z.uuid().safeParse(id).success) return { error: "Unknown plan." };
  const p = input.data;
  const features = withFeatureDependencies(form.getAll("feature").map(String).filter(isFeature));
  const values = [p.name, p.monthlyFee, p.maxStaff, p.maxBookings, p.smsCredits, p.isActive, features];
  try {
    if (id) await pool.query(
      "update plans set name = $1, monthly_fee = $2, max_staff = $3, max_bookings_month = $4, sms_credits = $5, is_active = $6, features = $7 where id = $8", [...values, id]);
    else await pool.query(
      "insert into plans (name, monthly_fee, max_staff, max_bookings_month, sms_credits, is_active, features) values ($1, $2, $3, $4, $5, $6, $7)", values);
  } catch (e) {
    if ((e as { code?: string }).code === "23505") return { error: "There's already a plan with that name." };
    throw e;
  }
  await logAdmin(me, id ? "plan.updated" : "plan.created", { detail: `${p.name}: ${p.monthlyFee}/mo, staff ${p.maxStaff ?? "∞"}, bookings ${p.maxBookings ?? "∞"}, ${features.length} features` });
  refresh();
  return { ok: "Plan saved." };
}

/** Puts a salon on a plan (or none), sets its monthly fee to the plan's, and optionally syncs its feature entitlements. */
export async function setPlan(tenantId: string, form: FormData) {
  const me = await requireAdmin();
  const planId = String(form.get("planId") ?? "");
  const syncFeatures = form.get("syncFeatures") === "on";
  if (!z.uuid().safeParse(tenantId).success || (planId && !z.uuid().safeParse(planId).success)) return;
  const { rows: [p] } = await pool.query(
    `update tenants t
        set plan_id = p.id,
            monthly_fee = coalesce(p.monthly_fee, t.monthly_fee),
            flags = case when $3 and p.id is not null then p.features else t.flags end
       from (select $2::uuid id) x left join plans p on p.id = x.id
      where t.id = $1 returning p.name`, [tenantId, planId || null, syncFeatures]);
  await logAdmin(me, "salon.plan_changed", { tenantId, detail: `${p?.name ?? "no plan"}${syncFeatures && p?.name ? " (features synced)" : ""}` });
  refresh();
}

/** 1.07: switches features on or off for one salon (platform entitlements). */
export async function setFlags(tenantId: string, _: FormState, form: FormData): Promise<FormState> {
  const me = await requireAdmin();
  if (!z.uuid().safeParse(tenantId).success) return { error: "Unknown salon." };
  const flags = withFeatureDependencies(form.getAll("flag").map(String).filter(isFeature));
  await pool.query("update tenants set flags = $2 where id = $1", [tenantId, flags]);
  await logAdmin(me, "salon.flags_changed", { tenantId, detail: `${flags.length} enabled (${flags.join(", ") || "none"})` });
  refresh();
  return { ok: `Saved (${flags.length} features entitled).` };
}
