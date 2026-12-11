// Server helpers for the platform console (/admin). Everything here runs as the DB owner through `pool`:
// callers must have passed requireAdmin().
import { connection } from "next/server";
import { cache } from "react";
import { auth } from "@/lib/auth/server";
import { ALL_FEATURES } from "@/lib/features";
import { pool, type Db } from "@/lib/db";

type Result = { error: { message?: string } | null };
type Admin = {
  impersonateUser(b: { userId: string }): Promise<Result>;
  stopImpersonating(): Promise<Result>;
  banUser(b: { userId: string; banReason?: string }): Promise<Result>;
  unbanUser(b: { userId: string }): Promise<Result>;
  revokeUserSessions(b: { userId: string }): Promise<Result>;
  setRole(b: { userId: string; role: "admin" | "user" }): Promise<Result>;
  createUser(b: { email: string; password: string; name: string; role: "admin" | "user" }): Promise<Result & { data?: { user?: { id: string } } | null }>;
};
/** Better Auth admin plugin. The server SDK proxies admin/* at runtime, but its client type leaves the plugin out. */
export const authAdmin = (auth as unknown as { admin: Admin }).admin;

/** Built-in salon roles whose defaults the platform edits (Owner always has everything). */
export const TEMPLATE_ROLES = ["Manager", "Receptionist", "Stylist"] as const;

export type Actor = { id: string; email: string };

/** One admin_audit row. Salon name and target email are looked up now, so the entry outlives them. */
export async function logAdmin(actor: Actor, action: string, o: { tenantId?: string; targetUserId?: string; detail?: string } = {}) {
  await pool.query(
    `insert into admin_audit (actor_id, actor_email, action, tenant_id, tenant_name, target_user_id, target_email, detail)
     values ($1, $2, $3, $4, (select name from tenants where id = $4), $5, (select email from neon_auth."user" where id = $5), $6)`,
    [actor.id, actor.email, action, o.tenantId ?? null, o.targetUserId ?? null, o.detail ?? null],
  );
}

/**
 * A new salon on the platform's default plan, fees and trial.
 * Its insert trigger seeds the roles. 23505 = slug taken, 23514 = slug reserved.
 */
export async function insertTenant(c: Db, t: { slug: string; name: string; timezone: string; currency: string }) {
  const s = await getPlatformSettings();
  const { rows: [{ id }] } = await c.query(
    `insert into tenants (slug, name, timezone, currency, monthly_fee, setup_fee, trial_ends_on, plan_id, flags)
     values ($1, $2, $3, $4, $5, $6, current_date + $7::int, $8,
             coalesce((select features from plans where id = $8), $9::text[])) returning id`,
    [t.slug, t.name, t.timezone, t.currency, s.default_monthly_fee, s.default_setup_fee, s.trial_days, s.default_plan_id, ALL_FEATURES]);
  return id as string;
}

export type PlatformSettings = {
  platform_name: string; support_email: string | null; help_url: string | null; signup_open: boolean; require_2fa: boolean; billing_currency: string;
  default_monthly_fee: string; default_setup_fee: string; trial_days: number;
  default_timezone: string; default_currency: string; default_plan_id: string | null;
  disabled_features: string[];
};

/** Request-time data: connection() first, so a caller racing the session read doesn't query during prerender. */
export const getPlatformSettings = cache(async (): Promise<PlatformSettings> => {
  await connection();
  return (await pool.query("select * from platform_settings")).rows[0];
});

/** The platform's calendar day (UTC). */
export const platformToday = () => new Date().toISOString().slice(0, 10);

/** Money in the platform's billing currency. */
export const money = (amount: number | string, currency: string) =>
  new Intl.NumberFormat("en", { style: "currency", currency, maximumFractionDigits: 2 }).format(Number(amount));

/** The user menu's help entries (1.82), from the platform settings. */
export async function helpItems() {
  const s = await getPlatformSettings();
  return [
    ...(s.help_url ? [{ href: s.help_url, label: "Help centre" }] : []),
    ...(s.support_email ? [{ href: `mailto:${s.support_email}`, label: "Contact support" }] : []),
  ];
}
