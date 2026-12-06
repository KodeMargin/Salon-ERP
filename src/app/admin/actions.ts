"use server";

import { randomBytes } from "node:crypto";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import type { FormState } from "@/components/action-form";
import { authAdmin, insertTenant, logAdmin } from "@/lib/admin";
import { requireAdmin, sha256 } from "@/lib/auth/server";
import { addDaysIso, extendPaidUntil } from "@/lib/billing";
import { pool, transaction, type Db } from "@/lib/db";
import { appUrl, invite, send } from "@/lib/email";
import { firstIssue, optionalEmail } from "@/lib/validation";

// Admin actions run as the owner role through `pool`: tenants can't be created through app_user (002_rls.sql).


const newTenant = z.object({
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9-]{3,40}$/, "Slug: 3-40 lowercase letters, digits or dashes."),
  name: z.string().trim().min(1, "Enter the salon name.").max(100),
  timezone: z.string().refine((tz) => Intl.supportedValuesOf("timeZone").includes(tz), "Pick a time zone."),
  currency: z.string().refine((c) => Intl.supportedValuesOf("currency").includes(c), "Pick a currency."),
  ownerEmail: optionalEmail,
});

/** Replaces any open invite for `email` with a fresh Owner invite (7 days, single use); returns its token. */
async function ownerInvite(c: Db, tenantId: string, email: string) {
  const token = randomBytes(32).toString("base64url");
  await c.query("delete from invites where tenant_id = $1 and used_at is null and lower(email) = $2", [tenantId, email]);
  await c.query(
    `insert into invites (tenant_id, email, role_id, token_hash, expires_at)
     select $1, $2, id, $3, now() + interval '7 days' from roles where tenant_id = $1 and is_owner`,
    [tenantId, email, sha256(token)]);
  return token;
}

/** Emails the invite after the response; the link is also returned for when the email lands in spam. */
function sendOwnerInvite(tenantId: string, email: string, salon: string, token: string) {
  const link = `${appUrl()}/invite/${token}`;
  after(() => send(pool, "email", { id: tenantId, name: "Aura", email: null }, invite(email, salon, "Owner", link)));
  return link;
}

/** FR-03: create a salon (empty, the owner fills it in) and optionally invite its owner. */
export async function createTenant(_: FormState, form: FormData): Promise<FormState> {
  const me = await requireAdmin();
  const input = newTenant.safeParse(Object.fromEntries(form));
  if (!input.success) return { error: firstIssue(input.error) };
  const t = input.data;
  let created: { id: string; token: string | null };
  try {
    // Two statements: the insert trigger seeds the salon's roles, and a CTE wouldn't see them.
    created = await transaction(async (c) => {
      const id = await insertTenant(c, t);
      return { id, token: t.ownerEmail ? await ownerInvite(c, id, t.ownerEmail) : null };
    });
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === "23505") return { error: "That slug is taken." };
    if (code === "23514") return { error: "That slug is reserved. Pick another." };
    throw e;
  }
  await logAdmin(me, "salon.created", { tenantId: created.id, detail: t.ownerEmail ? `owner invite to ${t.ownerEmail}` : undefined });
  if (created.token) sendOwnerInvite(created.id, t.ownerEmail!, t.name, created.token);
  // The link stays out of the URL (history, logs); "Invite owner" on the detail page issues a fresh one to copy.
  redirect(`/admin/tenants/${created.id}?created=1`);
}

/** Invite (or re-invite) a salon's owner from its detail page. */
export async function inviteOwner(tenantId: string, _: FormState, form: FormData): Promise<FormState> {
  const me = await requireAdmin();
  const email = z.object({ email: z.string().trim().toLowerCase().pipe(z.email("Enter a valid email.")) }).safeParse(Object.fromEntries(form));
  if (!email.success) return { error: firstIssue(email.error) };
  if (!z.uuid().safeParse(tenantId).success) return { error: "Unknown salon." };
  const { rows: [t] } = await pool.query("select name from tenants where id = $1", [tenantId]);
  if (!t) return { error: "Unknown salon." };
  const token = await transaction((c) => ownerInvite(c, tenantId, email.data.email));
  await logAdmin(me, "salon.owner_invited", { tenantId, detail: email.data.email });
  refresh();
  const link = sendOwnerInvite(tenantId, email.data.email, t.name, token);
  return { ok: `Invite emailed to ${email.data.email}. Link (works once, 7 days): ${link}` };
}

/** FR-04: subscription status, changed by hand in v1. paused / cancelled hide the booking page. */
export async function setSubscription(tenantId: string, form: FormData) {
  const me = await requireAdmin();
  const status = z.enum(["trial", "active", "paused", "cancelled"]).safeParse(form.get("status"));
  if (!status.success || !z.uuid().safeParse(tenantId).success) return;
  await pool.query("update tenants set subscription_status = $2 where id = $1", [tenantId, status.data]);
  await logAdmin(me, "salon.status_changed", { tenantId, detail: status.data });
  refresh();
}

/**
 * FR-05, 1.07: log in as the salon's owner (Better Auth admin plugin); the /app banner has the way back. Only while the
 * owner has let support in (Settings → Security), and each visit goes in both audit logs.
 */
export async function impersonate(tenantId: string): Promise<FormState> {
  const me = await requireAdmin();
  if (!z.uuid().safeParse(tenantId).success) return { error: "Unknown salon." };
  const { rows: [consent] } = await pool.query("select 1 from tenants where id = $1 and support_access_until > now()", [tenantId]);
  if (!consent) return { error: "The owner hasn't let support in. Ask them to allow it under Settings → Security." };
  const { rows } = await pool.query(
    `select m.user_id from tenant_members m join roles r on r.tenant_id = m.tenant_id and r.id = m.role_id
      where m.tenant_id = $1 and r.is_owner order by m.user_id limit 1`, [tenantId]);
  if (!rows[0]) return { error: "This salon has no owner login yet." };
  const { error } = await authAdmin.impersonateUser({ userId: rows[0].user_id });
  if (error) return { error: error.message ?? "Couldn't log in as the owner." };
  await logAdmin(me, "salon.impersonated", { tenantId, targetUserId: rows[0].user_id });
  await pool.query( // the salon's own log; the admin's email is the label, as support isn't a salon member
    "insert into audit_log (tenant_id, actor, action, entity, entity_id, label) values ($1, null, 'support.accessed', 'tenant', $1, $2)",
    [tenantId, `Support (${me.email})`]);
  redirect("/app");
}

export async function stopImpersonating() {
  await authAdmin.stopImpersonating();
  redirect("/admin/tenants");
}

const money = z.coerce.number().min(0, "Amounts can't be negative.").max(1_000_000);
const day = z.union([z.literal("").transform(() => null), z.iso.date()]);

/** Fees and dates on a salon's billing panel. */
export async function updateBilling(tenantId: string, _: FormState, form: FormData): Promise<FormState> {
  const me = await requireAdmin();
  const input = z.object({ monthlyFee: money, setupFee: money, trialEndsOn: day, paidUntil: day }).safeParse(Object.fromEntries(form));
  if (!input.success) return { error: firstIssue(input.error) };
  if (!z.uuid().safeParse(tenantId).success) return { error: "Unknown salon." };
  const b = input.data;
  await pool.query(
    "update tenants set monthly_fee = $2, setup_fee = $3, trial_ends_on = $4, paid_until = $5 where id = $1",
    [tenantId, b.monthlyFee, b.setupFee, b.trialEndsOn, b.paidUntil]);
  await logAdmin(me, "billing.updated", { tenantId, detail: `monthly ${b.monthlyFee}, setup ${b.setupFee}, trial to ${b.trialEndsOn ?? "-"}, paid to ${b.paidUntil ?? "-"}` });
  refresh();
  return { ok: "Saved." };
}

const payment = z.object({
  tenantId: z.uuid("Pick a salon."),
  kind: z.enum(["subscription", "setup", "other"]),
  amount: z.coerce.number().positive("Enter the amount received.").max(1_000_000),
  months: z.coerce.number().int().min(0).max(36),
  paidOn: z.iso.date("Enter the date it was paid."),
  method: z.enum(["bank", "card", "cash", "other"]),
  reference: z.string().trim().max(100),
  note: z.string().trim().max(500),
});

/**
 * Record money received from a salon. A subscription payment extends paid_until by `months`
 * (from paid_until if still running, else from the payment day) and moves a trial or paused salon to active.
 */
export async function recordPayment(_: FormState, form: FormData): Promise<FormState> {
  const me = await requireAdmin();
  const input = payment.safeParse(Object.fromEntries(form));
  if (!input.success) return { error: firstIssue(input.error) };
  const p = input.data;
  if (p.kind === "subscription" && p.months < 1) return { error: "A subscription payment covers at least one month." };
  if (p.paidOn > addDaysIso(new Date().toISOString().slice(0, 10), 1)) return { error: "The payment date is in the future." };
  const found = await transaction(async (c) => {
    const { rows: [t] } = await c.query("select to_char(paid_until, 'YYYY-MM-DD') paid_until from tenants where id = $1 for update", [p.tenantId]);
    if (!t) return false;
    await c.query(
      `insert into platform_payments (tenant_id, kind, amount, months, paid_on, method, reference, note, recorded_by)
       values ($1, $2, $3, $4, $5, $6, nullif($7, ''), nullif($8, ''), $9)`,
      [p.tenantId, p.kind, p.amount, p.kind === "subscription" ? p.months : 0, p.paidOn, p.method, p.reference, p.note, me.id]);
    if (p.kind === "subscription") await c.query(
      `update tenants set paid_until = $2,
              subscription_status = case when subscription_status in ('trial', 'paused') then 'active' else subscription_status end
        where id = $1`,
      [p.tenantId, extendPaidUntil(t.paid_until, p.paidOn, p.months)]);
    return true;
  });
  if (!found) return { error: "Unknown salon." };
  await logAdmin(me, "billing.payment_recorded", { tenantId: p.tenantId, detail: `${p.kind} ${p.amount}${p.kind === "subscription" ? ` for ${p.months} mo` : ""} (${p.method})` });
  refresh();
  return { ok: "Payment recorded." };
}
