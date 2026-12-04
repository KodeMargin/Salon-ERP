"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import type { FormState } from "@/components/action-form";
import { requirePermission } from "@/lib/auth/server";
import { withUser } from "@/lib/db";
import { checkbox, optional } from "@/lib/validation";

const serviceSchema = z.object({
  id: z.union([z.literal(""), z.uuid()]).optional(),
  name: z.string().trim().min(1, "Enter the service name.").max(100),
  category: optional(50),
  description: optional(1000),
  duration: z.coerce.number().int("Duration must be whole minutes.").min(5, "Duration must be at least 5 minutes.").max(720, "Duration can be at most 12 hours."),
  // kept as a string so numeric(10,2) gets it exactly
  price: z.string().trim().regex(/^\d{1,8}(\.\d{1,2})?$/, "Enter a price like 25 or 12.50."),
  priceFrom: checkbox,
  isActive: checkbox,
  taxRateId: z.union([z.literal(""), z.uuid()]).optional().transform((v) => v || null),
});

export async function saveService(_: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requirePermission("services:manage");
  const input = serviceSchema.safeParse(Object.fromEntries(form));
  if (!input.success) return { error: input.error.issues[0].message };
  const s = input.data;
  const values = [tenant.id, s.name, s.category, s.description, s.duration, s.price, s.priceFrom, s.isActive, s.taxRateId];

  await withUser(user.id, (c) =>
    s.id
      ? c.query(
          `update services set name = $2, category = $3, description = $4, duration_min = $5, price = $6, price_from = $7, is_active = $8,
                  tax_rate_id = $9
            where tenant_id = $1 and id = $10`,
          [...values, s.id],
        )
      : c.query(
          `insert into services (tenant_id, name, category, description, duration_min, price, price_from, is_active, tax_rate_id, sort_order)
           select $1, $2, $3, $4, $5, $6, $7, $8, $9, coalesce(max(sort_order) + 1, 0) from services where tenant_id = $1`,
          values,
        ),
  );
  refresh();
  return { ok: s.id ? "Service saved." : "Service added." };
}

/** Swap a service with its neighbour in the same category, then renumber that category 0..n. */
export async function moveService(id: string, dir: "up" | "down") {
  const { user, tenant } = await requirePermission("services:manage");
  if (!z.uuid().safeParse(id).success) return;
  await withUser(user.id, async (c) => {
    const { rows } = await c.query(
      `select id from services
        where tenant_id = $1 and category is not distinct from (select category from services where id = $2 and tenant_id = $1)
        order by sort_order, name, id`,
      [tenant.id, id],
    );
    const ids: string[] = rows.map((r) => r.id);
    const i = ids.indexOf(id), j = dir === "up" ? i - 1 : i + 1;
    if (i < 0 || j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    await c.query(
      `update services s set sort_order = o.n - 1 from unnest($2::uuid[]) with ordinality o(id, n)
        where s.tenant_id = $1 and s.id = o.id`,
      [tenant.id, ids],
    );
  });
  refresh();
}

export async function deleteService(id: string): Promise<FormState> {
  const { user, tenant } = await requirePermission("services:manage");
  if (!z.uuid().safeParse(id).success) return { error: "Unknown service." };
  try {
    await withUser(user.id, (c) => c.query("delete from services where id = $1 and tenant_id = $2", [id, tenant.id]));
  } catch (e) {
    // bookings keep their service: hide it instead of deleting history
    if ((e as { code?: string }).code === "23503") return { error: "This service has bookings. Untick “Bookable” to hide it instead." };
    throw e;
  }
  refresh();
  return { ok: "Service deleted." };
}
