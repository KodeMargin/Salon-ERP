"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import type { FormState } from "@/components/action-form";
import { logAdmin, TEMPLATE_ROLES } from "@/lib/admin";
import { requireAdmin } from "@/lib/auth/server";
import { withRequirements } from "@/lib/auth/permissions";
import { transaction } from "@/lib/db";

/** Default permissions a built-in role starts with in new salons. Existing salons keep theirs. */
export async function saveRoleTemplate(role: string, _: FormState, form: FormData): Promise<FormState> {
  const me = await requireAdmin();
  const name = z.enum(TEMPLATE_ROLES).safeParse(role);
  if (!name.success) return { error: "Unknown role." };
  const perms = withRequirements(form.getAll("permission").map(String));
  await transaction(async (c) => {
    await c.query("delete from role_templates where role_name = $1", [name.data]);
    await c.query("insert into role_templates (role_name, permission) select $1, unnest($2::text[])", [name.data, perms]);
  });
  await logAdmin(me, "role_template.updated", { detail: `${name.data}: ${perms.length} permissions` });
  refresh();
  return { ok: `Saved. New salons give ${name.data} these ${perms.length} permissions.` };
}
