"use server";

import { randomBytes } from "node:crypto";
import { refresh } from "next/cache";
import { z } from "zod";
import type { FormState } from "@/components/action-form";
import { authAdmin, logAdmin } from "@/lib/admin";
import { auth, requireAdmin } from "@/lib/auth/server";
import { pool } from "@/lib/db";
import { appUrl } from "@/lib/email";
import { firstIssue } from "@/lib/validation";

const fail = (error: { message?: string } | null, fallback: string): FormState => ({ error: error?.message ?? fallback });

async function target(userId: string) {
  if (!z.uuid().safeParse(userId).success) return null;
  const { rows: [u] } = await pool.query(`select id, email, role from neon_auth."user" where id = $1`, [userId]);
  return u as { id: string; email: string; role: string | null } | undefined ?? null;
}

/** Locks the user out and ends their sessions (Better Auth admin plugin). */
export async function banUser(userId: string, _: FormState, form: FormData): Promise<FormState> {
  const me = await requireAdmin();
  const u = await target(userId);
  if (!u) return { error: "Unknown user." };
  if (u.id === me.id) return { error: "You can't ban yourself." };
  const reason = String(form.get("reason") ?? "").trim().slice(0, 200) || undefined;
  const { error } = await authAdmin.banUser({ userId, banReason: reason });
  if (error) return fail(error, "Couldn't ban this user.");
  await logAdmin(me, "user.banned", { targetUserId: userId, detail: reason });
  refresh();
  return { ok: `${u.email} is banned and signed out.` };
}

export async function unbanUser(userId: string): Promise<FormState> {
  const me = await requireAdmin();
  const u = await target(userId);
  if (!u) return { error: "Unknown user." };
  const { error } = await authAdmin.unbanUser({ userId });
  if (error) return fail(error, "Couldn't unban this user.");
  await logAdmin(me, "user.unbanned", { targetUserId: userId });
  refresh();
  return { ok: `${u.email} can sign in again.` };
}

export async function revokeSessions(userId: string): Promise<FormState> {
  const me = await requireAdmin();
  const u = await target(userId);
  if (!u) return { error: "Unknown user." };
  const { error } = await authAdmin.revokeUserSessions({ userId });
  if (error) return fail(error, "Couldn't sign this user out.");
  await logAdmin(me, "user.sessions_revoked", { targetUserId: userId });
  refresh();
  return { ok: `${u.email} is signed out everywhere.` };
}

/** Same email as "Forgot password", so the platform never sees or sets the password. */
export async function sendPasswordReset(userId: string): Promise<FormState> {
  const me = await requireAdmin();
  const u = await target(userId);
  if (!u) return { error: "Unknown user." };
  const { error } = await auth.requestPasswordReset({ email: u.email, redirectTo: `${appUrl()}/reset-password` });
  if (error) return fail(error, "Couldn't send the reset email.");
  await logAdmin(me, "user.password_reset_sent", { targetUserId: userId });
  return { ok: `Password reset link emailed to ${u.email}.` };
}

/** Promote to or demote from platform admin. Never yourself, never the last admin. */
export async function setPlatformAdmin(userId: string, makeAdmin: boolean): Promise<FormState> {
  const me = await requireAdmin();
  const u = await target(userId);
  if (!u) return { error: "Unknown user." };
  if (!makeAdmin) {
    if (u.id === me.id) return { error: "You can't remove your own admin access. Ask another admin." };
    const { rows: [{ n }] } = await pool.query(`select count(*)::int n from neon_auth."user" where role = 'admin'`);
    if (n <= 1) return { error: "This is the last platform admin." };
  }
  const { error } = await authAdmin.setRole({ userId, role: makeAdmin ? "admin" : "user" });
  if (error) return fail(error, "Couldn't change this user's access.");
  await logAdmin(me, makeAdmin ? "admin.granted" : "admin.revoked", { targetUserId: userId });
  refresh();
  return { ok: makeAdmin ? `${u.email} is now a platform admin.` : `${u.email} is no longer a platform admin.` };
}

const newAdmin = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email("Enter a valid email.")),
  name: z.string().trim().min(1, "Enter their name.").max(100),
});

/**
 * Add a platform admin. An existing login is promoted; otherwise an account is created with a random
 * password and a password reset email is sent, so they choose their own.
 */
export async function inviteAdmin(_: FormState, form: FormData): Promise<FormState> {
  const me = await requireAdmin();
  const input = newAdmin.safeParse(Object.fromEntries(form));
  if (!input.success) return { error: firstIssue(input.error) };
  const { email, name } = input.data;
  const { rows: [existing] } = await pool.query(`select id from neon_auth."user" where lower(email) = $1`, [email]);
  if (existing) return setPlatformAdmin(existing.id, true);

  const { data, error } = await authAdmin.createUser({ email, name, password: randomBytes(24).toString("base64url"), role: "admin" });
  if (error || !data?.user) return fail(error, "Couldn't create the account.");
  const { error: resetErr } = await auth.requestPasswordReset({ email, redirectTo: `${appUrl()}/reset-password` });
  await logAdmin(me, "admin.invited", { targetUserId: data.user.id });
  refresh();
  if (resetErr) return { ok: `Created admin account for ${email}, but the password-reset email failed (${resetErr.message}). Use "Send password reset" on their user page.` };
  return { ok: `Created an admin account for ${email} and emailed them a link to set their password.` };
}

/** 1.03: for a lost phone. Their 2FA is removed and their sessions end; owners and admins set it up again at next sign-in. */
export async function resetTwoFactor(userId: string): Promise<FormState> {
  const me = await requireAdmin();
  const u = await target(userId);
  if (!u) return { error: "Unknown user." };
  const { rowCount } = await pool.query("delete from user_totp where user_id = $1", [userId]);
  if (!rowCount) return { error: `${u.email} doesn't use two-factor.` };
  await authAdmin.revokeUserSessions({ userId });
  await logAdmin(me, "user.2fa_reset", { targetUserId: userId });
  refresh();
  return { ok: `Two-factor reset for ${u.email}; they're signed out everywhere.` };
}
