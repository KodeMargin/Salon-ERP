"use server";

import { redirect } from "next/navigation";
import type { FormState } from "@/components/action-form";
import { currentUser, markMfaPassed } from "@/lib/auth/server";
import { checkCode } from "@/lib/auth/totp";

export async function verifyTwoFactor(_: FormState, form: FormData): Promise<FormState> {
  const user = await currentUser();
  if (!user) redirect("/login");
  const error = await checkCode(user.id, String(form.get("code") ?? ""));
  if (error) return { error };
  await markMfaPassed();
  redirect((user as { role?: string }).role === "admin" ? "/admin" : "/app");
}
