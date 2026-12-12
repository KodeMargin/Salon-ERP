"use server";

import { randomBytes } from "node:crypto";
import { refresh } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import type { FormState } from "@/components/action-form";
import { requirePermission, sha256, type TenantContext } from "@/lib/auth/server";
import { withRequirements } from "@/lib/auth/permissions";
import { pool, withUser, type Db } from "@/lib/db";
import { appUrl, invite, send } from "@/lib/email";
import { firstIssue } from "@/lib/validation";

// RLS (003_roles.sql) is the backstop: team.manage to write, and only owners touch the Owner role.
// The checks here give clear messages and keep at least one owner.

const isUuid = (id: string) => z.uuid().safeParse(id).success;
const unknownMember = { error: "Unknown team member." };
const OWNERS_ONLY = { error: "Only an owner can give or take away the Owner role." };

const inviteSchema = z.object({
  email: z.string().trim().toLowerCase().max(200).pipe(z.email("Enter a valid email.")),
  roleId: z.uuid("Pick a role."),
  staffId: z.union([z.literal(""), z.uuid()]).transform((s) => s || null),
});

/** Replaces any open invite for this email (or staff profile) and returns a fresh one-time link (valid 7 days). */
export async function inviteMember(_: FormState, form: FormData): Promise<FormState> {
  const { user, tenant, role: me } = await requirePermission("members:invite");
  const input = inviteSchema.safeParse(Object.fromEntries(form));
  if (!input.success) return { error: firstIssue(input.error) };
  const { email, roleId, staffId } = input.data;
  const token = randomBytes(32).toString("base64url");
  const result = await withUser(user.id, async (c) => {
    const { rows: [role] } = await c.query("select name, is_owner from roles where tenant_id = $1 and id = $2", [tenant.id, roleId]);
    if (!role) return { error: "Unknown role." };
    if (role.is_owner && !me.isOwner) return OWNERS_ONLY;
    await c.query(
      "delete from invites where tenant_id = $1 and used_at is null and (lower(email) = $2 or staff_id = $3)", [tenant.id, email, staffId]);
    await c.query(
      `insert into invites (tenant_id, email, role_id, staff_id, token_hash, expires_at)
       values ($1, $2, $3, $4, $5, now() + interval '7 days')`,
      [tenant.id, email, roleId, staffId, sha256(token)],
    );
    return { role: role.name as string };
  });
  if ("error" in result) return result;
  refresh();
  const link = `${appUrl()}/invite/${token}`;
  after(() => send(pool, "email", { id: tenant.id, name: tenant.name, email: null }, invite(email, tenant.name, result.role, link)));
  // The link is shown too, for when the email lands in spam or Resend isn't set up yet.
  return { ok: `Invite emailed to ${email}. You can also send them this link (works once, expires in 7 days): ${link}` };
}

/** The member's current role, the new one (if any), and how many owners the salon has. */
async function ownerCheck(c: Db, ctx: TenantContext, userId: string, newRoleId: string | null) {
  const { rows: [m] } = await c.query(
    `select r.is_owner, (select is_owner from roles where tenant_id = $1 and id = $3) new_is_owner,
            (select count(*)::int from tenant_members m2 join roles r2 on r2.tenant_id = m2.tenant_id and r2.id = m2.role_id
              where m2.tenant_id = $1 and r2.is_owner) owners
       from tenant_members m join roles r on r.tenant_id = m.tenant_id and r.id = m.role_id
      where m.tenant_id = $1 and m.user_id = $2`,
    [ctx.tenant.id, userId, newRoleId],
  );
  if (!m || (newRoleId && m.new_is_owner === null)) return unknownMember;
  const losesOwner = m.is_owner && !m.new_is_owner; // also true when removing (new_is_owner is null)
  if ((m.is_owner || m.new_is_owner) && !ctx.role.isOwner) return OWNERS_ONLY;
  // ponytail: two owners demoting each other at the same instant could both pass; add a constraint trigger if that matters.
  if (losesOwner && m.owners < 2) return { error: "A salon needs at least one owner. Make someone else an owner first." };
  return null;
}

export async function setMemberRole(userId: string, _: FormState, form: FormData): Promise<FormState> {
  const ctx = await requirePermission("members:update");
  const roleId = z.uuid().safeParse(form.get("roleId"));
  if (!isUuid(userId) || !roleId.success) return unknownMember;
  if (userId === ctx.user.id && !ctx.role.isOwner) return { error: "You can’t change your own role." };
  const error = await withUser(ctx.user.id, async (c) => {
    const problem = await ownerCheck(c, ctx, userId, roleId.data);
    if (problem) return problem;
    await c.query("update tenant_members set role_id = $3 where tenant_id = $1 and user_id = $2", [ctx.tenant.id, userId, roleId.data]);
    return null;
  });
  if (error) return error;
  refresh();
  return { ok: "Role changed." };
}

/** Takes away their access to this salon. Their login and any staff profile stay. */
export async function removeMember(userId: string): Promise<FormState> {
  const ctx = await requirePermission("members:remove");
  if (!isUuid(userId)) return unknownMember;
  const error = await withUser(ctx.user.id, async (c) => {
    const problem = await ownerCheck(c, ctx, userId, null);
    if (problem) return problem;
    await c.query("delete from tenant_members where tenant_id = $1 and user_id = $2", [ctx.tenant.id, userId]);
    return null;
  });
  if (error) return error;
  refresh();
  return { ok: "Removed." };
}

export async function setMemberStaff(userId: string, _: FormState, form: FormData): Promise<FormState> {
  const ctx = await requirePermission("members:update");
  const parsed = z.union([z.literal(""), z.uuid()]).safeParse(String(form.get("staffId") ?? ""));
  if (!isUuid(userId) || !parsed.success) return unknownMember;
  const staffId = parsed.data || null;
  try {
    const error = await withUser(ctx.user.id, async (c) => {
      const { rows: [m] } = await c.query(
        `select r.is_owner from tenant_members m join roles r on r.tenant_id = m.tenant_id and r.id = m.role_id
          where m.tenant_id = $1 and m.user_id = $2`, [ctx.tenant.id, userId]);
      if (!m) return unknownMember;
      if (m.is_owner && !ctx.role.isOwner) return OWNERS_ONLY;
      if (staffId) {
        const { rows: [taken] } = await c.query(
          "select 1 from tenant_members where tenant_id = $1 and staff_id = $2 and user_id <> $3",
          [ctx.tenant.id, staffId, userId]);
        if (taken) return { error: "That staff profile is already linked to another login." };
      }
      await c.query("update tenant_members set staff_id = $3 where tenant_id = $1 and user_id = $2", [ctx.tenant.id, userId, staffId]);
      return null;
    });
    if (error) return error;
  } catch (e) {
    if ((e as { code?: string }).code === "23505") return { error: "That staff profile is already linked to another login." };
    if ((e as { code?: string }).code === "23503") return { error: "Unknown staff profile." };
    throw e;
  }
  refresh();
  return { ok: staffId ? "Staff profile linked." : "Staff profile unlinked." };
}

export async function resendInvite(id: string): Promise<FormState> {
  const { user, tenant, role: me } = await requirePermission("members:invite");
  if (!isUuid(id)) return { error: "Unknown invite." };
  const token = randomBytes(32).toString("base64url");
  const result = await withUser(user.id, async (c) => {
    const { rows: [inv] } = await c.query<{ email: string; role_name: string; is_owner: boolean }>(
      `select i.email, r.name role_name, r.is_owner from invites i join roles r on r.tenant_id = i.tenant_id and r.id = i.role_id
        where i.tenant_id = $1 and i.id = $2 and i.used_at is null`, [tenant.id, id]);
    if (!inv) return { error: "Invite not found or already used." };
    if (inv.is_owner && !me.isOwner) return OWNERS_ONLY;
    await c.query("update invites set token_hash = $3, expires_at = now() + interval '7 days' where tenant_id = $1 and id = $2",
      [tenant.id, id, sha256(token)]);
    return inv;
  });
  if ("error" in result) return result;
  refresh();
  const link = `${appUrl()}/invite/${token}`;
  after(() => send(pool, "email", { id: tenant.id, name: tenant.name, email: null }, invite(result.email, tenant.name, result.role_name, link)));
  return { ok: `Fresh invite emailed to ${result.email}. Link: ${link}` };
}

export async function revokeInvite(id: string) {
  const { user, tenant } = await requirePermission("members:invite");
  if (!isUuid(id)) return;
  await withUser(user.id, (c) => c.query("delete from invites where tenant_id = $1 and id = $2", [tenant.id, id]));
  refresh();
}

const roleName = z.string().trim().min(1, "Name the role.").max(50, "Role names can be at most 50 characters.");

/**
 * Creates (id null) or updates a role (AMS SetInstituteRolePermissions). Ticking an action adds its resource's
 * :view. Only real changes are written, so the audit trigger records one row per grant or revoke.
 */
export async function saveRole(id: string | null, _: FormState, form: FormData): Promise<FormState> {
  const { user, tenant, role: me } = await requirePermission("roles:manage");
  if (id !== null && !isUuid(id)) return { error: "Unknown role." };
  const name = roleName.safeParse(form.get("name") ?? "");
  if (!name.success) return { error: firstIssue(name.error) };
  const permissions = withRequirements(form.getAll("permission").map(String));
  // Lockout guard: you can't take role management away from your own role (an owner's role is never edited).
  if (id === me.id && !permissions.includes("roles:manage"))
    return { error: "You can’t remove “Manage roles” from your own role. It would lock you out of this page." };
  try {
    const result = await withUser(user.id, async (c) => {
      let roleId = id;
      if (roleId === null) {
        roleId = (await c.query("insert into roles (tenant_id, name) values ($1, $2) returning id", [tenant.id, name.data])).rows[0].id;
      } else {
        const { rows: [r] } = await c.query("select name, is_system from roles where tenant_id = $1 and id = $2 and not is_owner", [tenant.id, roleId]);
        if (!r) return { error: "Unknown role." };
        if (r.is_system && r.name !== name.data) return { error: "Built-in roles can’t be renamed. Add a new role instead." };
        await c.query("update roles set name = $3 where tenant_id = $1 and id = $2", [tenant.id, roleId, name.data]);
      }
      await c.query("delete from role_permissions where role_id = $1 and permission <> all($2::text[])", [roleId, permissions]);
      await c.query(
        "insert into role_permissions (tenant_id, role_id, permission) select $1, $2, unnest($3::text[]) on conflict do nothing",
        [tenant.id, roleId, permissions]);
      return null;
    });
    if (result) return result;
  } catch (e) {
    if ((e as { code?: string }).code === "23505") return { error: "There’s already a role with that name." };
    throw e;
  }
  refresh();
  return { ok: id === null ? "Role added." : "Role saved." };
}

export async function deleteRole(id: string): Promise<FormState> {
  const { user, tenant } = await requirePermission("roles:manage");
  if (!isUuid(id)) return { error: "Unknown role." };
  try {
    // Open invites for the role go with it (on delete cascade). RLS refuses built-in roles; this says why.
    const { rowCount } = await withUser(user.id, (c) =>
      c.query("delete from roles where tenant_id = $1 and id = $2 and not is_owner and not is_system", [tenant.id, id]));
    if (!rowCount) return { error: "Built-in roles can’t be deleted." };
  } catch (e) {
    if ((e as { code?: string }).code === "23503") return { error: "People still have this role. Give them another role first." };
    throw e;
  }
  refresh();
  return { ok: "Role deleted." };
}
