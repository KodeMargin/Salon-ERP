// Not "use server": the invite page calls this while rendering, which React forbids for Server Functions (error #441).
import { sha256 } from "@/lib/auth/server";
import { pool } from "@/lib/db";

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
