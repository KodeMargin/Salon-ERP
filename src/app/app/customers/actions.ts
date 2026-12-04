"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { FormState } from "@/components/action-form";
import { requirePermission } from "@/lib/auth/server";
import { pool, withUser } from "@/lib/db";
import { optional } from "@/lib/validation";
import { ALERTS } from "../bookings/status";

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

/** 1.27: the standard alerts ticked, plus custom ones separated by commas. */
export async function saveAlerts(id: string, _: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requirePermission("customers:update");
  if (!z.uuid().safeParse(id).success) return unknown;
  const custom = String(form.get("custom") ?? "").split(",").map((a) => a.trim()).filter(Boolean);
  const alerts = [...new Set([...form.getAll("alert").map(String).filter((a) => ALERTS.includes(a)), ...custom])];
  if (alerts.length > 10 || alerts.some((a) => a.length > 40)) return { error: "At most 10 alerts of up to 40 characters each." };
  await withUser(user.id, (c) => c.query("update customers set alerts = $3 where tenant_id = $1 and id = $2", [tenant.id, id, alerts]));
  refresh();
  return { ok: "Alerts saved." };
}

/**
 * FR-47 GDPR erasure. bookings.customer_id is not null, so the customer row stays as "Deleted customer" with every
 * personal field cleared, plus the free-text notes on their appointments, their manage links and their address in the
 * message log. Visit history stays as numbers.
 */
export async function anonymiseCustomer(id: string, _: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requirePermission("customers:delete");
  if (!z.uuid().safeParse(id).success) return unknown;
  if (form.get("confirm") !== "yes") return { error: "Tick the box to confirm. This can't be undone." };
  const old = await withUser(user.id, async (c) => {
    const { rows: [old] } = await c.query("select email, phone from customers where tenant_id = $1 and id = $2", [tenant.id, id]);
    await c.query(
      `update customers set name = 'Deleted customer', email = null, phone = null, notes = null, alerts = '{}', anonymised_at = now()
        where tenant_id = $1 and id = $2`, [tenant.id, id]);
    await c.query(
      "update appointments set customer_note = null, internal_note = null, manage_token_hash = null where tenant_id = $1 and customer_id = $2",
      [tenant.id, id]);
    return old;
  });
  // messages isn't granted to app_user (006_schema_decisions.sql), so this runs as the owner role, scoped to the salon.
  if (old) await pool.query("update messages set recipient = 'erased' where tenant_id = $1 and recipient = any($2)",
    [tenant.id, [old.email, old.phone].filter(Boolean)]);
  redirect("/app/customers");
}
