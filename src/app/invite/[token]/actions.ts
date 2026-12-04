"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { auth, currentUser, sha256 } from "@/lib/auth/server";
import { pool } from "@/lib/db";
import type { FormState } from "@/app/login/actions";

// Invites are read with `pool` (bypasses RLS): the visitor isn't a member yet, the token hash is the authorisation.
export async function findInvite(token: string) {
  const { rows } = await pool.query(
    `select i.email, r.name as role, r.is_owner, t.name as tenant_name, s.name as staff_name
       from invites i join tenants t on t.id = i.tenant_id
       join roles r on r.tenant_id = i.tenant_id and r.id = i.role_id
       left join staff s on s.tenant_id = i.tenant_id and s.id = i.staff_id
      where i.token_hash = $1 and i.used_at is null and i.expires_at > now()`,
    [sha256(token)],
  );
  return rows[0] as { email: string; role: string; is_owner: boolean; tenant_name: string; staff_name: string | null } | undefined;
}

/** Marks the invite used and adds the membership in one statement, so a token works once. */
async function claim(token: string, user: { id: string; email: string }) {
  const { rowCount } = await pool.query(
    `with inv as (
       update invites set used_at = now()
        where token_hash = $1 and used_at is null and expires_at > now() and lower(email) = lower($2)
        returning tenant_id, role_id, staff_id)
     insert into tenant_members (tenant_id, user_id, role_id, staff_id)
     select tenant_id, $3, role_id, staff_id from inv
     on conflict (tenant_id, user_id) do update
       set staff_id = coalesce(excluded.staff_id, tenant_members.staff_id),
           -- an owner who also takes bookings stays owner
           role_id = case when is_owner_role(tenant_members.role_id) then tenant_members.role_id else excluded.role_id end`,
    [sha256(token), user.email, user.id],
  );
  if (!rowCount) return { error: "This invite is invalid, expired or already used." };
  redirect("/app");
}

/** Signed-in user whose email matches the invite. */
export async function acceptInvite(token: string): Promise<FormState> {
  const user = await currentUser();
  if (!user) redirect(`/invite/${token}`);
  return claim(token, user);
}

/** Signed-out visitor: create the account (or sign in to an existing one), then claim. */
export async function joinWithPassword(token: string, _: FormState, form: FormData): Promise<FormState> {
  const invite = await findInvite(token);
  if (!invite) return { error: "This invite is invalid, expired or already used." };
  const input = z
    .object({ name: z.string().trim().min(1, "Enter your name").max(100), password: z.string().min(8, "Password must be at least 8 characters").max(128) })
    .safeParse(Object.fromEntries(form));
  if (!input.success) return { error: input.error.issues[0].message };

  const { name, password } = input.data;
  let res = await auth.signUp.email({ email: invite.email, password, name });
  // The SDK normalises codes (upstream USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL becomes validation_failed/422); only the message is reliable.
  if (res.error && /exist/i.test(res.error.message ?? "")) res = await auth.signIn.email({ email: invite.email, password });
  if (res.error)
    return { error: res.error.code === "invalid_credentials" ? "An account with this email already exists. Enter its password, or reset it from the sign-in page." : res.error.message };
  return claim(token, res.data!.user);
}
