import { connection } from "next/server";
import { cache } from "react";
import type { Rules } from "@/lib/booking";
import { pool } from "@/lib/db";
import { resolveFeatures, type Feature } from "@/lib/features";
import { formatPrice } from "@/lib/format";

export type PublicTenant = Rules & {
  slug: string; name: string; logo_url: string | null; brand_color: string | null; phone: string | null; email: string | null;
  address: string | null; instagram: string | null; facebook: string | null; tiktok: string | null; website: string | null; about: string | null; currency: string; subscription_status: string;
  cancel_window_hours: number | null; late_cancel_fee: string | null; no_show_fee: string | null; booking_terms: string | null;
  site: unknown; // readSite() in src/lib/site.ts
  flags: string[]; disabled_features: string[];
  features: Feature[];
};

/** Public pages read with `pool` (no RLS), so everything after this filters by the tenant id it returns. */
export const getPublicTenant = cache(async (slug: string) => {
  await connection();
  if (!/^[a-z0-9-]{3,40}$/.test(slug)) return null;
  const [{ rows }, { rows: [ps] }] = await Promise.all([
    pool.query<Omit<PublicTenant, "features">>("select * from tenants where slug = $1", [slug]),
    pool.query<{ disabled_features: string[] }>("select disabled_features from platform_settings"),
  ]);
  const t = rows[0];
  if (!t) return null;
  const features = resolveFeatures({
    platformDisabled: ps?.disabled_features ?? [],
    tenantFlags: t.flags,
    tenantDisabled: t.disabled_features,
  });
  return { ...t, features } as PublicTenant;
});

export const hasPublicFeature = (t: PublicTenant, f: Feature) => t.features.includes(f);

/** FR-03: paused / cancelled salons or salons with online booking switched off show "temporarily unavailable". */
export const isOpen = (t: PublicTenant) =>
  (t.subscription_status === "trial" || t.subscription_status === "active") && hasPublicFeature(t, "online_booking");

/** 1.28: how long before the visit the manage link stops cancelling and rescheduling, in minutes. */
export const changeCutoffMin = (t: PublicTenant) =>
  Math.max(t.min_notice_min, hasPublicFeature(t, "cancellation_policy") ? (t.cancel_window_hours ?? 0) * 60 : 0);

/** The cancellation policy in plain words, or null when the feature is off or no window/fees are set. */
export function policyText(t: PublicTenant) {
  if (!hasPublicFeature(t, "cancellation_policy")) return null;
  const parts = [];
  if (t.cancel_window_hours) parts.push(`Free cancellation or rescheduling up to ${t.cancel_window_hours} hour${t.cancel_window_hours === 1 ? "" : "s"} before your appointment.`);
  if (Number(t.late_cancel_fee)) parts.push(`Late cancellations are charged ${formatPrice(t.late_cancel_fee!, t.currency)}, payable at your next visit.`);
  if (Number(t.no_show_fee)) parts.push(`Missed appointments (no-shows) are charged ${formatPrice(t.no_show_fee!, t.currency)}, payable at your next visit.`);
  return parts.length ? parts.join(" ") : null;
}
