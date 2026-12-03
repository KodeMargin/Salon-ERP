"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { FormState } from "@/components/action-form";
import { requirePermission } from "@/lib/auth/server";
import { withUser } from "@/lib/db";
import { optional } from "@/lib/validation";

const unknown = { error: "Unknown customer." };

export async function saveCustomerNotes(id: string, _: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requirePermission("customers:update");
  if (!z.uuid().safeParse(id).success) return unknown;
  const notes = optional(2000).safeParse(form.get("notes") ?? "");
  if (!notes.success) return { error: "Notes can be at most 2000 characters." };
  await withUser(user.id, (c) => c.query("update customers set notes = $3 where tenant_id = $1 and id = $2", [tenant.id, id, notes.data]));
  refresh();
  return { ok: "Notes saved." };
}

/**
 * FR-47 GDPR erasure. bookings.customer_id is not null, so the customer row stays as "Deleted customer" with every
 * personal field cleared, plus the free-text notes on their bookings and their manage links. Visit history stays as numbers.
 */
export async function anonymiseCustomer(id: string, _: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requirePermission("customers:delete");
  if (!z.uuid().safeParse(id).success) return unknown;
  if (form.get("confirm") !== "yes") return { error: "Tick the box to confirm. This can't be undone." };
  await withUser(user.id, async (c) => {
    await c.query(
      `update customers set name = 'Deleted customer', email = null, phone = null, notes = null, anonymised_at = now()
        where tenant_id = $1 and id = $2`, [tenant.id, id]);
    await c.query(
      "update bookings set customer_note = null, internal_note = null, manage_token_hash = null where tenant_id = $1 and customer_id = $2",
      [tenant.id, id]);
  });
  redirect("/app/customers");
}
