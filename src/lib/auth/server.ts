import { createNeonAuth } from "@neon/auth/next/server";
import { createHash } from "node:crypto";
import { forbidden, notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";
import { withUser } from "@/lib/db";
import { ALL_PERMISSIONS, type Permission } from "./permissions";

export const auth = createNeonAuth({
  baseUrl: process.env.NEON_AUTH_BASE_URL!,
  cookies: { secret: process.env.NEON_AUTH_COOKIE_SECRET! },
});

/** One session read per request. */
export const getSession = cache(async () => {
  await connection(); // stop prerender here; otherwise the SDK logs the cookies() abort as an error
  const { data, error } = await auth.getSession();
  // Couldn't reach Neon Auth (network drop, 5xx): that's not a signed-out user. Throw to src/app/error.tsx
  // (Try again) instead of returning null, which every caller turns into a redirect to /login.
  if (error && (!error.status || error.status >= 500)) throw new Error(`Session check failed: ${error.message}`);
  return data;
});

export async function currentUser() {
  return (await getSession())?.user ?? null;
}

/** Set while a platform admin is logged in as a salon owner (FR-05). */
export const impersonatedBy = async () => ((await getSession())?.session as { impersonatedBy?: string | null } | undefined)?.impersonatedBy ?? null;

export const unauthorized = () => Response.json({ error: "Unauthorized" }, { status: 401 });

/** sha256 hex, for invite and booking-manage tokens. */
export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export type TenantContext = {
  user: { id: string; email: string; name: string };
  tenant: { id: string; slug: string; name: string; timezone: string; currency: string; subscriptionStatus: string; logoUrl: string | null };
  role: { id: string; name: string; isOwner: boolean };
  /** The login's staff profile, if any: "own bookings" are this staff member's. */
  staffId: string | null;
  permissions: Permission[];
  can: (p: Permission) => boolean;
};

/** Signed-in user + their salon and role. Redirects to /login otherwise. One DB read per request. */
export const getTenantContext = cache(async (): Promise<TenantContext> => {
  const user = await currentUser();
  if (!user) redirect("/login");
  // ponytail: first membership wins; add a tenant switcher when someone belongs to two salons.
  const m = await withUser(user.id, async (c) => {
    const { rows } = await c.query(
      `select t.id, t.slug, t.name, t.timezone, t.currency, t.subscription_status, t.logo_url, m.staff_id,
              r.id role_id, r.name role_name, r.is_owner,
              array(select permission from role_permissions rp where rp.role_id = r.id) permissions
         from tenant_members m join tenants t on t.id = m.tenant_id
         join roles r on r.tenant_id = m.tenant_id and r.id = m.role_id
        where m.user_id = $1 order by t.created_at limit 1`,
      [user.id],
    );
    return rows[0];
  });
  if (!m) redirect((user as { role?: string }).role === "admin" ? "/admin" : "/login?error=no-salon"); // platform admins have no salon
  // Exactly what has_perm() sees, so the UI never offers what RLS refuses.
  const permissions: Permission[] = m.is_owner ? ALL_PERMISSIONS : m.permissions;
  return {
    user: { id: user.id, email: user.email, name: user.name },
    tenant: { id: m.id, slug: m.slug, name: m.name, timezone: m.timezone, currency: m.currency, subscriptionStatus: m.subscription_status, logoUrl: m.logo_url },
    role: { id: m.role_id, name: m.role_name, isOwner: m.is_owner },
    staffId: m.staff_id,
    permissions,
    can: (p) => permissions.includes(p),
  };
});

/**
 * The [Authorize(Policy = "x:y")] of every /app page, action and route: passes with any one of `perms`, else 403.
 * RLS (db/migrations/004_permissions.sql) enforces the same permissions on the data.
 */
export async function requirePermission(...perms: [Permission, ...Permission[]]) {
  const ctx = await getTenantContext();
  if (!perms.some(ctx.can)) forbidden();
  return ctx;
}

export async function requireAdmin() {
  const user = await currentUser();
  if (!user) redirect("/login");
  if ((user as { role?: string }).role !== "admin") notFound();
  return user;
}
