import { connection } from "next/server";
import { cache } from "react";
import type { Rules } from "@/lib/booking";
import { pool } from "@/lib/db";
import { formatPrice } from "@/lib/format";

export type PublicTenant = Rules & {
  slug: string; name: string; logo_url: string | null; brand_color: string | null; phone: string | null; email: string | null;
  address: string | null; instagram: string | null; facebook: string | null; tiktok: string | null; website: string | null; about: string | null; currency: string; subscription_status: string;
  cancel_window_hours: number | null; late_cancel_fee: string | null; no_show_fee: string | null; booking_terms: string | null;
};

/** Public pages read with `pool` (no RLS), so everything after this filters by the tenant id it returns. */
export const getPublicTenant = cache(async (slug: string) => {
  await connection();
  if (!/^[a-z0-9-]{3,40}$/.test(slug)) return null;
  const { rows } = await pool.query<PublicTenant>("select * from tenants where slug = $1", [slug]);
  return rows[0] ?? null;
});

/** FR-03: paused / cancelled salons show "temporarily unavailable" instead of taking bookings. */
export const isOpen = (t: PublicTenant) => t.subscription_status === "trial" || t.subscription_status === "active";

/** Brand colour as the theme's primary, with readable text on top. Unset (or the old #111827 form default) means Oxblood. */
export function brandStyle(hex: string | null) {
  const c = /^#[0-9a-f]{6}$/i.test(hex ?? "") && hex!.toLowerCase() !== "#111827" ? hex! : "#6b1f2e";
  const n = parseInt(c.slice(1), 16);
  const light = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255 > 0.6;
  return { "--primary": c, "--ring": c, "--primary-foreground": light ? "#111827" : "#ffffff" } as React.CSSProperties;
}

/** 1.28: how long before the visit the manage link stops cancelling and rescheduling, in minutes. */
export const changeCutoffMin = (t: PublicTenant) => Math.max(t.min_notice_min, (t.cancel_window_hours ?? 0) * 60);

/** The cancellation policy in one sentence, or null when the salon has none beyond the minimum notice. */
export function policyText(t: PublicTenant) {
  const parts = [];
  if (t.cancel_window_hours) parts.push(`Cancel or reschedule online up to ${t.cancel_window_hours} hour${t.cancel_window_hours === 1 ? "" : "s"} before your appointment.`);
  if (Number(t.late_cancel_fee)) parts.push(`Later cancellations are charged ${formatPrice(t.late_cancel_fee!, t.currency)}.`);
  if (Number(t.no_show_fee)) parts.push(`Missed appointments are charged ${formatPrice(t.no_show_fee!, t.currency)}.`);
  return parts.length ? parts.join(" ") : null;
}
