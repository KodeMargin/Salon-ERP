"use server";

import { randomBytes } from "node:crypto";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import type { FormState } from "@/components/action-form";
import { auth, requireAdmin, sha256 } from "@/lib/auth/server";
import { pool, transaction } from "@/lib/db";
import { appUrl, invite, send } from "@/lib/email";
import { firstIssue, optionalEmail } from "@/lib/validation";

// Admin actions run as the owner role through `pool`: tenants can't be created through app_user (002_rls.sql).

// The server SDK proxies admin/* endpoints at runtime, but its client type leaves out the admin plugin.
type Result = { error: { message?: string } | null };
const admin = (auth as unknown as { admin: { impersonateUser(b: { userId: string }): Promise<Result>; stopImpersonating(): Promise<Result> } }).admin;

const newTenant = z.object({
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9-]{3,40}$/, "Slug: 3–40 lowercase letters, digits or dashes."),
  name: z.string().trim().min(1, "Enter the salon name.").max(100),
  timezone: z.string().refine((tz) => Intl.supportedValuesOf("timeZone").includes(tz), "Pick a time zone."),
  currency: z.string().refine((c) => Intl.supportedValuesOf("currency").includes(c), "Pick a currency."),
  ownerEmail: optionalEmail,
});

/** FR-03: create a salon (empty, the owner fills it in) and optionally invite its owner. */
export async function createTenant(_: FormState, form: FormData): Promise<FormState> {
  await requireAdmin();
  const input = newTenant.safeParse(Object.fromEntries(form));
  if (!input.success) return { error: firstIssue(input.error) };
  const t = input.data;
  const token = randomBytes(32).toString("base64url");
  try {
    // Two statements: the insert trigger seeds the salon's roles, and a CTE wouldn't see them.
    await transaction(async (c) => {
      const { rows: [{ id }] } = await c.query(
        "insert into tenants (slug, name, timezone, currency) values ($1, $2, $3, $4) returning id", [t.slug, t.name, t.timezone, t.currency]);
      if (t.ownerEmail) await c.query(
        `insert into invites (tenant_id, email, role_id, token_hash, expires_at)
         select $1, $2, id, $3, now() + interval '7 days' from roles where tenant_id = $1 and is_owner`,
        [id, t.ownerEmail, sha256(token)]);
    });
    refresh();
    if (!t.ownerEmail) return { ok: `Created /${t.slug}.` };
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === "23505") return { error: "That slug is taken." };
    if (code === "23514") return { error: "That slug is reserved. Pick another." };
    throw e;
  }
  const link = `${appUrl()}/invite/${token}`;
  after(() => send({ name: "Aura", email: null }, invite(t.ownerEmail!, t.name, "Owner", link)));
  return { ok: `Created /${t.slug} and emailed ${t.ownerEmail} an invite. Link (works once, 7 days): ${link}` };
}

/** FR-04: subscription status, changed by hand in v1. paused / cancelled hide the booking page. */
export async function setSubscription(tenantId: string, form: FormData) {
  await requireAdmin();
  const status = z.enum(["trial", "active", "paused", "cancelled"]).safeParse(form.get("status"));
  if (!status.success || !z.uuid().safeParse(tenantId).success) return;
  await pool.query("update tenants set subscription_status = $2 where id = $1", [tenantId, status.data]);
  refresh();
}

/** FR-05: log in as the salon's owner (Better Auth admin plugin); the /app banner has the way back. */
export async function impersonate(tenantId: string): Promise<FormState> {
  await requireAdmin();
  if (!z.uuid().safeParse(tenantId).success) return { error: "Unknown salon." };
  const { rows } = await pool.query(
    `select m.user_id from tenant_members m join roles r on r.tenant_id = m.tenant_id and r.id = m.role_id
      where m.tenant_id = $1 and r.is_owner order by m.user_id limit 1`, [tenantId]);
  if (!rows[0]) return { error: "This salon has no owner login yet." };
  const { error } = await admin.impersonateUser({ userId: rows[0].user_id });
  if (error) return { error: error.message ?? "Couldn't log in as the owner." };
  redirect("/app");
}

export async function stopImpersonating() {
  await admin.stopImpersonating();
  redirect("/admin/tenants");
}
