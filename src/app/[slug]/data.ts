import { connection } from "next/server";
import { cache } from "react";
import type { Rules } from "@/lib/booking";
import { pool } from "@/lib/db";

export type PublicTenant = Rules & {
  slug: string; name: string; logo_url: string | null; brand_color: string | null; phone: string | null; email: string | null;
  address: string | null; instagram: string | null; about: string | null; currency: string; subscription_status: string;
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

/** Brand colour as the theme's primary, with readable text on top. */
export function brandStyle(hex: string | null) {
  const c = /^#[0-9a-f]{6}$/i.test(hex ?? "") ? hex! : "#111827";
  const n = parseInt(c.slice(1), 16);
  const light = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255 > 0.6;
  return { "--primary": c, "--ring": c, "--primary-foreground": light ? "#111827" : "#ffffff" } as React.CSSProperties;
}
