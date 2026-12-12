"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { ACTING_COOKIE, auth, MFA_COOKIE } from "@/lib/auth/server";
import { appUrl } from "@/lib/email";

export type FormState = { error?: string; sent?: boolean } | undefined;

const email = z.string().trim().toLowerCase().pipe(z.email()); // trim before validating
const password = z.string().min(8, "Password must be at least 8 characters").max(128);

function safeNext(raw: FormDataEntryValue | null) {
  const s = typeof raw === "string" ? raw.trim() : "";
  return s.startsWith("/") && !s.startsWith("//") && !s.startsWith("/login") ? s : null;
}

export async function signIn(_: FormState, form: FormData): Promise<FormState> {
  const input = z.object({ email, password: z.string().min(1) }).safeParse(Object.fromEntries(form));
  if (!input.success) return { error: "Enter your email and password." };
  const { data, error } = await auth.signIn.email(input.data);
  if (error) return { error: error.code === "invalid_credentials" ? "Wrong email or password." : error.message };
  // Platform admins go to their console even if they also belong to a salon.
  const next = safeNext(form.get("next"));
  redirect(next ?? ((data?.user as { role?: string } | undefined)?.role === "admin" ? "/admin" : "/app"));
}

export async function signOut() {
  const jar = await cookies();
  jar.delete(MFA_COOKIE);
  jar.delete(ACTING_COOKIE);
  await auth.signOut();
  redirect("/login");
}

export async function requestPasswordReset(_: FormState, form: FormData): Promise<FormState> {
  const input = email.safeParse(form.get("email"));
  if (!input.success) return { error: "Enter a valid email." };
  // Neon Auth checks redirectTo against the branch's trusted origins.
  const { error } = await auth.requestPasswordReset({ email: input.data, redirectTo: `${appUrl()}/reset-password` });
  if (error) return { error: error.message };
  return { sent: true }; // same answer whether or not the account exists
}

export async function resetPassword(_: FormState, form: FormData): Promise<FormState> {
  const input = z.object({ token: z.string().min(1), password }).safeParse(Object.fromEntries(form));
  if (!input.success) return { error: input.error.issues[0].message };
  const confirm = String(form.get("confirmPassword") ?? "");
  if (confirm && confirm !== input.data.password) return { error: "The two passwords don't match." };
  const { error } = await auth.resetPassword({ token: input.data.token, newPassword: input.data.password });
  if (error) return { error: "This reset link is invalid or has expired. Request a new one." };
  redirect("/login?reset=1");
}
