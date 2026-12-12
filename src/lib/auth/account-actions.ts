"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import type { FormState } from "@/components/action-form";
import { checkCode, mustUseTwoFactor, regenerateRecoveryCodes } from "@/lib/auth/totp";
import { auth, currentUser, getTenantContext, isPinSwitched } from "@/lib/auth/server";
import { pool } from "@/lib/db";
import { hashPin, PIN } from "@/lib/security";

// 1.79 sessions, 1.03 two-factor, 1.80 PIN: each acts on the signed-in login only.

/** By session id: tokens are credentials and never go to the browser. */
export async function revokeSession(id: string): Promise<FormState> {
  if (await isPinSwitched()) return { error: "Switch back to your own login to manage sessions." };
  if (!(await currentUser())) return { error: "Sign in again." };
  const { data } = await auth.listSessions();
  const token = (data as { id: string; token: string }[] | null)?.find((s) => s.id === id)?.token;
  if (!token) return { error: "That device is already signed out." };
  const { error } = await auth.revokeSession({ token });
  if (error) return { error: error.message ?? "Couldn't sign that device out." };
  refresh();
  return { ok: "Signed out." };
}

export async function revokeOtherSessions(): Promise<FormState> {
  if (await isPinSwitched()) return { error: "Switch back to your own login to manage sessions." };
  if (!(await currentUser())) return { error: "Sign in again." };
  const { error } = await auth.revokeOtherSessions();
  if (error) return { error: error.message ?? "Couldn't sign the other devices out." };
  refresh();
  return { ok: "Every other device is signed out." };
}

export async function changePassword(_: FormState, form: FormData): Promise<FormState> {
  if (await isPinSwitched()) return { error: "Switch back to your own login to change your password." };
  if (!(await currentUser())) return { error: "Sign in again." };
  const currentPassword = String(form.get("currentPassword") ?? "");
  const newPassword = String(form.get("newPassword") ?? "");
  const confirmPassword = String(form.get("confirmPassword") ?? "");
  if (!currentPassword) return { error: "Enter your current password." };
  const parsed = z.string().min(8, "New password must be at least 8 characters.").max(128).safeParse(newPassword);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  if (newPassword !== confirmPassword) return { error: "The new passwords don't match." };
  const { error } = await auth.changePassword({ currentPassword, newPassword, revokeOtherSessions: false });
  if (error) return { error: error.code === "invalid_credentials" || error.code === "INVALID_PASSWORD" ? "Current password is incorrect." : error.message ?? "Couldn't update your password." };
  return { ok: "Password updated." };
}


export async function generateBackupCodes(): Promise<FormState> {
  if (await isPinSwitched()) return { error: "Switch back to your own login to manage backup codes." };
  const user = await currentUser();
  if (!user) return { error: "Sign in again." };
  const codes = await regenerateRecoveryCodes(user.id);
  refresh();
  return { ok: `Save these one-time backup codes now (previous codes are replaced): ${codes.join(" · ")}` };
}

export async function turnOffTwoFactor(_: FormState, form: FormData): Promise<FormState> {
  if (await isPinSwitched()) return { error: "Switch back to your own login to change two-factor authentication." };
  const user = await currentUser();
  if (!user) return { error: "Sign in again." };
  if (await mustUseTwoFactor(user as { id: string; role?: string })) return { error: "Owners and platform admins must keep two-factor on." };
  const error = await checkCode(user.id, String(form.get("code") ?? ""));
  if (error) return { error };
  await pool.query("delete from user_totp where user_id = $1", [user.id]);
  refresh();
  return { ok: "Two-factor is off." };
}

/** 1.80: the login's own PIN for this salon (never the PIN of whoever is acting on the device). */
export async function savePin(_: FormState, form: FormData): Promise<FormState> {
  const { tenant, user, device } = await getTenantContext();
  if (device) return { error: "Switch back to your own login to change its PIN." };
  const pin = String(form.get("pin") ?? "");
  if (!PIN.test(pin)) return { error: "A PIN is 4 to 6 digits." };
  if (pin !== form.get("pin2")) return { error: "The two PINs don't match." };
  await pool.query(
    `insert into member_pins (tenant_id, user_id, pin_hash) values ($1, $2, $3)
     on conflict (tenant_id, user_id) do update set pin_hash = excluded.pin_hash, failed = 0, locked_until = null`,
    [tenant.id, user.id, hashPin(pin)]);
  refresh();
  return { ok: "PIN saved." };
}

export async function removePin(): Promise<FormState> {
  const { tenant, user, device } = await getTenantContext();
  if (device) return { error: "Switch back to your own login to remove its PIN." };
  await pool.query("delete from member_pins where tenant_id = $1 and user_id = $2", [tenant.id, user.id]);
  refresh();
  return { ok: "PIN removed." };
}
