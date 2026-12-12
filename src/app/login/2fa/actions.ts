"use server";

import { redirect } from "next/navigation";
import { currentUser, markMfaPassed, mfaStatus } from "@/lib/auth/server";
import { checkCode, regenerateRecoveryCodes } from "@/lib/auth/totp";

export type TwoFactorState = { error?: string; codes?: string[]; next?: string } | undefined;

function safeNext(raw: FormDataEntryValue | null) {
  const s = typeof raw === "string" ? raw.trim() : "";
  return s.startsWith("/") && !s.startsWith("//") && !s.startsWith("/login") ? s : null;
}

export async function verifyTwoFactor(_: TwoFactorState, form: FormData): Promise<TwoFactorState> {
  const user = await currentUser();
  if (!user) redirect("/login");
  const { enrolled } = await mfaStatus(user.id);
  const error = await checkCode(user.id, String(form.get("code") ?? ""));
  if (error) return { error };
  await markMfaPassed();
  const dest = safeNext(form.get("next")) ?? ((user as { role?: string }).role === "admin" ? "/admin" : "/app");
  if (!enrolled) {
    const codes = await regenerateRecoveryCodes(user.id);
    return { codes, next: dest };
  }
  redirect(dest);
}
