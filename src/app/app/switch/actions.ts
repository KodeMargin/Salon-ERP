"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import type { FormState } from "@/components/action-form";
import { getTenantContext, setActing } from "@/lib/auth/server";
import { pool } from "@/lib/db";
import { checkPin } from "@/lib/security";

/** 1.80: someone at the shared device unlocks it as themselves with their PIN. 5 wrong tries lock that PIN for 15 minutes. */
export async function switchUser(userId: string, _: FormState, form: FormData): Promise<FormState> {
  const { tenant, user, device } = await getTenantContext();
  if (!tenant.pinSwitching) return { error: "PIN switching is off for this salon." };
  if (!z.uuid().safeParse(userId).success) return { error: "Pick who you are." };
  const login = device ?? user;
  const { rows: [p] } = await pool.query(
    "select pin_hash, locked_until > now() locked from member_pins where tenant_id = $1 and user_id = $2", [tenant.id, userId]);
  if (!p) return { error: "This person has no PIN. They set one under Account and security." };
  if (p.locked) return { error: "Too many wrong PINs. Try again in 15 minutes, or set a new PIN." };
  if (!checkPin(String(form.get("pin") ?? ""), p.pin_hash)) {
    await pool.query(
      `update member_pins set failed = failed + 1, locked_until = case when failed + 1 >= 5 then now() + interval '15 minutes' end
        where tenant_id = $1 and user_id = $2`, [tenant.id, userId]);
    return { error: "Wrong PIN." };
  }
  await pool.query("update member_pins set failed = 0, locked_until = null where tenant_id = $1 and user_id = $2", [tenant.id, userId]);
  await setActing(userId === login.id ? null : userId);
  redirect("/app");
}

/** Back to the login the device is signed in with (only allowed directly if that login has no PIN set). */
export async function switchBack() {
  const { tenant, device } = await getTenantContext();
  if (device) {
    const { rows: [p] } = await pool.query(
      "select 1 from member_pins where tenant_id = $1 and user_id = $2", [tenant.id, device.id]);
    if (p) redirect("/app/switch");
  }
  await setActing(null);
  redirect("/app");
}
