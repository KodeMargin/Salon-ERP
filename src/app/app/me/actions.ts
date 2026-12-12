"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import type { FormState } from "@/components/action-form";
import { requireFeature } from "@/lib/auth/server";
import { withUser } from "@/lib/db";

/**
 * The login's own staff profile: which services they do. Asked once on first login (the layout shows MyServices until
 * staff.services_chosen_at is set) and changeable on Profile. RLS (019) only lets a member change their own rows.
 */
export async function saveMyServices(_: FormState, form: FormData): Promise<FormState> {
  const { user, tenant, staffId } = await requireFeature("bookings");
  if (!staffId) return { error: "Your login isn’t linked to a staff profile. Ask your manager to link it." };
  const services = z.array(z.uuid()).max(500).safeParse(form.getAll("service"));
  if (!services.success) return { error: "Unknown service." };
  // The composite FK rejects a service from another salon.
  await withUser(user.id, async (c) => {
    await c.query(
      `delete from staff_services ss using services v
        where ss.tenant_id = $1 and ss.staff_id = $2
          and v.tenant_id = ss.tenant_id and v.id = ss.service_id
          and v.is_active and not v.is_addon`, [tenant.id, staffId]);
    await c.query(
      `insert into staff_services (tenant_id, staff_id, service_id)
       select $1, $2, unnest($3::uuid[])
       on conflict do nothing`, [tenant.id, staffId, services.data]);
    await c.query("select mark_services_chosen($1)", [tenant.id]);
  });
  refresh();
  return { ok: services.data.length ? "Your services are saved." : "Saved. Customers can’t book you until you tick at least one service." };
}
