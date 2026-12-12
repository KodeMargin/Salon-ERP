import { createNeonAuth } from "@neon/auth/next/server";
import { createHash } from "node:crypto";
import { cookies } from "next/headers";
import { forbidden, notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";
import { pool, withUser } from "@/lib/db";
import { resolveEntitledFeatures, resolveFeatures, type Feature } from "@/lib/features";
import { sign, unsign } from "@/lib/security";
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

// ============ 1.03 two-factor ============
// The `mfa` cookie is the session id signed with DATA_KEY: this session has passed its code.
export const MFA_COOKIE = "mfa";
export const ACTING_COOKIE = "acting";
const cookieOpts = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/" };

export const sessionId = async () => ((await getSession())?.session as { id?: string } | undefined)?.id ?? null;

/** After a correct code: this session needn't ask again (30 days, or until it ends). */
export async function markMfaPassed() {
  const id = await sessionId();
  if (id) (await cookies()).set(MFA_COOKIE, sign(id), { ...cookieOpts, maxAge: 30 * 86400 });
}

/** Whether this user has 2FA on, and whether they must (owners and platform admins, when the platform requires it). */
export const mfaStatus = cache(async (userId: string) => {
  const { rows: [r] } = await pool.query(
    `select exists (select 1 from user_totp where user_id = $1 and enabled_at is not null) enrolled,
            (select require_2fa from platform_settings) required`, [userId]);
  return r as { enrolled: boolean; required: boolean };
});

/** Sends the user to /login/2fa until this session has passed a code. Support sessions (impersonation) are the admin's own. */
async function requireSecondFactor(userId: string, mustHave: boolean) {
  if (await impersonatedBy()) return;
  const [{ enrolled, required }, id, jar] = await Promise.all([mfaStatus(userId), sessionId(), cookies()]);
  if (!enrolled && !(mustHave && required)) return;
  if (!enrolled || unsign(jar.get(MFA_COOKIE)?.value) !== id) redirect("/login/2fa");
}

// ============ 1.80 PIN switching ============
/** Who is acting at a shared device: the session id and member, signed. Only read while the salon has PIN switching on. */
export async function setActing(userId: string | null) {
  const [id, jar] = await Promise.all([sessionId(), cookies()]);
  if (!userId || !id) jar.delete(ACTING_COOKIE);
  else jar.set(ACTING_COOKIE, sign(`${id}:${userId}`), { ...cookieOpts, maxAge: 12 * 3600 });
}

/** True while a PIN-switched user is acting on the signed-in device. */
export async function isPinSwitched() {
  const [id, jar] = await Promise.all([sessionId(), cookies()]);
  if (!id) return false;
  const raw = unsign(jar.get(ACTING_COOKIE)?.value);
  return !!raw && raw.startsWith(`${id}:`);
}

export type TenantContext = {
  user: { id: string; email: string; name: string; photo: string | null };
  /** Set while someone else is acting on this login's device with their PIN (1.80): the login's own user. */
  device: { id: string; name: string; email: string } | null;
  tenant: {
    id: string; slug: string; name: string; timezone: string; currency: string; subscriptionStatus: string; logoUrl: string | null;
    idleLogoutMin: number | null; pinSwitching: boolean; flags: string[]; disabledFeatures: string[];
  };
  role: { id: string; name: string; isOwner: boolean };
  /** The login's staff profile, if any: "own bookings" are this staff member's. */
  staffId: string | null;
  permissions: Permission[];
  can: (p: Permission) => boolean;
  /** Effective active features after platform global switches, salon entitlements, salon opt-outs and dependencies. */
  features: Feature[];
  /** Features allowed for this salon by the platform (layers 1 + 2), before salon-level opt-outs. */
  entitledFeatures: Feature[];
  hasFeature: (f: Feature) => boolean;
};

async function membership(userId: string, tenantId: string | null) {
  // ponytail: first membership wins; add a tenant switcher when someone belongs to two salons.
  return withUser(userId, async (c) => {
    const { rows } = await c.query(
      `select t.id, t.slug, t.name, t.timezone, t.currency, t.subscription_status, t.logo_url, t.idle_logout_min, t.pin_switching, t.flags, t.disabled_features,
              m.staff_id, r.id role_id, r.name role_name, r.is_owner,
              coalesce((select s.photo_url from staff s where s.tenant_id = m.tenant_id and s.id = m.staff_id), m.photo_url) photo,
              array(select permission from role_permissions rp where rp.role_id = r.id) permissions
         from tenant_members m join tenants t on t.id = m.tenant_id
         join roles r on r.tenant_id = m.tenant_id and r.id = m.role_id
        where m.user_id = $1 and ($2::uuid is null or t.id = $2) order by t.created_at limit 1`,
      [userId, tenantId],
    );
    return rows[0];
  });
}

/**
 * Signed-in user + their salon and role. Redirects to /login otherwise, and to /login/2fa until a required code is in.
 * With PIN switching on (1.80), `user` is whoever unlocked the device with their PIN; `device` is the login itself.
 */
export const getTenantContext = cache(async (): Promise<TenantContext> => {
  const user = await currentUser();
  if (!user) redirect("/login");
  const [own, platformRow] = await Promise.all([
    membership(user.id, null),
    pool.query<{ disabled_features: string[] }>("select disabled_features from platform_settings").then((r) => r.rows[0]),
  ]);
  if (!own) redirect((user as { role?: string }).role === "admin" ? "/admin" : "/login?error=no-salon"); // platform admins have no salon
  await requireSecondFactor(user.id, own.is_owner);

  const platformDisabled = platformRow?.disabled_features ?? [];
  const entitledFeatures = resolveEntitledFeatures({ platformDisabled, tenantFlags: own.flags });
  const features = resolveFeatures({ platformDisabled, tenantFlags: own.flags, tenantDisabled: own.disabled_features });
  const hasFeature = (f: Feature) => features.includes(f);

  let m = own, actor: { id: string; email: string; name: string } = user, device: TenantContext["device"] = null;
  // 1.80, only while the salon has it on and the feature is enabled (1.07)
  const acting = own.pin_switching && hasFeature("pin_switching") ? unsign((await cookies()).get(ACTING_COOKIE)?.value)?.split(":") : undefined;
  if (acting?.[0] === (await sessionId()) && acting[1] !== user.id) {
    const [other, { rows: [u] }] = await Promise.all([
      membership(acting[1], own.id),
      pool.query(`select id, name, email from neon_auth."user" where id = $1`, [acting[1]]),
    ]);
    if (other && u) [m, actor, device] = [other, u, { id: user.id, name: user.name, email: user.email }];
  }
  // Exactly what has_perm() sees, so the UI never offers what RLS refuses.
  const permissions: Permission[] = m.is_owner ? ALL_PERMISSIONS : m.permissions;
  return {
    user: { id: actor.id, email: actor.email, name: actor.name, photo: m.photo },
    device,
    tenant: {
      id: m.id, slug: m.slug, name: m.name, timezone: m.timezone, currency: m.currency, subscriptionStatus: m.subscription_status,
      logoUrl: m.logo_url,
      idleLogoutMin: hasFeature("idle_logout") ? m.idle_logout_min : null,
      pinSwitching: m.pin_switching && hasFeature("pin_switching"),
      flags: m.flags,
      disabledFeatures: m.disabled_features ?? [],
    },
    role: { id: m.role_id, name: m.role_name, isOwner: m.is_owner },
    staffId: m.staff_id,
    permissions,
    can: (p) => permissions.includes(p),
    features,
    entitledFeatures,
    hasFeature,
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

/** Ensures a system feature is enabled for the current salon, else 403. */
export async function requireFeature(feature: Feature) {
  const ctx = await getTenantContext();
  if (!ctx.hasFeature(feature)) forbidden();
  return ctx;
}

/** Ensures both a system feature is enabled and the user holds at least one of `perms`, else 403. */
export async function requireFeaturePermission(feature: Feature, ...perms: [Permission, ...Permission[]]) {
  const ctx = await getTenantContext();
  if (!ctx.hasFeature(feature) || !perms.some(ctx.can)) forbidden();
  return ctx;
}

export async function requireAdmin() {
  const user = await currentUser();
  if (!user) redirect("/login");
  if ((user as { role?: string }).role !== "admin") notFound();
  await requireSecondFactor(user.id, true);
  return user;
}
