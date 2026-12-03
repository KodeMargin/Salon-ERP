import { createNeonAuth } from "@neon/auth/next/server";
import { createHash } from "node:crypto";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";
import { withUser } from "@/lib/db";

export const auth = createNeonAuth({
  baseUrl: process.env.NEON_AUTH_BASE_URL!,
  cookies: { secret: process.env.NEON_AUTH_COOKIE_SECRET! },
});

/** One session read per request. */
export const getSession = cache(async () => {
  await connection(); // stop prerender here; otherwise the SDK logs the cookies() abort as an error
  const { data } = await auth.getSession();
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
  tenant: { id: string; slug: string; name: string; timezone: string; currency: string; subscriptionStatus: string };
  role: "owner" | "staff";
  staffId: string | null;
};

/** Signed-in user + their salon. Redirects to /login otherwise. One DB read per request. */
export const getTenantContext = cache(async (): Promise<TenantContext> => {
  const user = await currentUser();
  if (!user) redirect("/login");
  // ponytail: first membership wins; add a tenant switcher when someone belongs to two salons.
  const m = await withUser(user.id, async (c) => {
    const { rows } = await c.query(
      `select t.id, t.slug, t.name, t.timezone, t.currency, t.subscription_status, m.role, m.staff_id
         from tenant_members m join tenants t on t.id = m.tenant_id
        where m.user_id = $1 order by t.created_at limit 1`,
      [user.id],
    );
    return rows[0];
  });
  if (!m) redirect((user as { role?: string }).role === "admin" ? "/admin" : "/login?error=no-salon"); // platform admins have no salon
  return {
    user: { id: user.id, email: user.email, name: user.name },
    tenant: { id: m.id, slug: m.slug, name: m.name, timezone: m.timezone, currency: m.currency, subscriptionStatus: m.subscription_status },
    role: m.role,
    staffId: m.staff_id,
  };
});

export async function requireOwner() {
  const ctx = await getTenantContext();
  if (ctx.role !== "owner") redirect("/app");
  return ctx;
}

export async function requireAdmin() {
  const user = await currentUser();
  if (!user) redirect("/login");
  if ((user as { role?: string }).role !== "admin") notFound();
  return user;
}
