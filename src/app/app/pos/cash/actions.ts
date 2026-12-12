"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import type { FormState } from "@/components/action-form";
import { requireFeaturePermission } from "@/lib/auth/server";
import { withUser } from "@/lib/db";
import { formatPrice } from "@/lib/format";
import { firstIssue } from "@/lib/validation";

const amount = z.string().trim().regex(/^\d{1,8}(\.\d{1,2})?$/, "Enter amounts like 100 or 12.50.");

/** 1.52: one drawer per salon is open at a time (cash_sessions_one_open). */
export async function openDrawer(_: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requireFeaturePermission("cash_drawer", "cash:close");
  const float = amount.safeParse(form.get("float"));
  if (!float.success) return { error: firstIssue(float.error) };
  try {
    await withUser(user.id, (c) => c.query("insert into cash_sessions (tenant_id, opening_float) values ($1, $2)", [tenant.id, float.data]));
  } catch (e) {
    if ((e as { code?: string }).code === "23505") return { error: "The drawer is open already." };
    throw e;
  }
  refresh();
  return { ok: "Drawer opened." };
}

const moveSchema = z.object({
  direction: z.enum(["in", "out"]),
  amount,
  reason: z.string().trim().min(1, "Say why, e.g. change from the bank or a supplier paid.").max(200),
});

/** Cash put in or taken out for something other than a sale. */
export async function moveCash(sessionId: string, _: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requireFeaturePermission("cash_drawer", "cash:close");
  const input = moveSchema.safeParse(Object.fromEntries(form));
  if (!input.success || !z.uuid().safeParse(sessionId).success) return { error: input.error ? firstIssue(input.error) : "Unknown drawer." };
  const m = input.data;
  if (Number(m.amount) === 0) return { error: "Enter an amount above zero." };
  const res = await withUser(user.id, async (c) => {
    const { rowCount } = await c.query(
      `insert into cash_movements (tenant_id, session_id, amount, reason)
       select $1, id, $3, $4 from cash_sessions where tenant_id = $1 and id = $2 and closed_at is null`,
      [tenant.id, sessionId, m.direction === "out" ? `-${m.amount}` : m.amount, m.reason]);
    if (!rowCount) return null;
    const { rows: [exp] } = await c.query<{ expected: string }>("select cash_expected($1) expected", [sessionId]);
    return Number(exp?.expected ?? 0);
  });
  if (res === null) return { error: "This drawer has been closed." };
  refresh();
  const warn = res < 0 ? ` Note: expected drawer balance is now negative (${formatPrice(res, tenant.currency)}).` : "";
  return { ok: (m.direction === "in" ? "Cash added." : "Cash taken out.") + warn };
}

/** Count the drawer and close it: the DB works out what should be there (cash_close trigger); the difference is the variance. */
export async function closeDrawer(sessionId: string, _: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requireFeaturePermission("cash_drawer", "cash:close");
  const counted = amount.safeParse(form.get("counted"));
  if (!counted.success) return { error: firstIssue(counted.error) };
  if (!z.uuid().safeParse(sessionId).success) return { error: "Unknown drawer." };
  const { rows: [s] } = await withUser(user.id, (c) => c.query(
    "update cash_sessions set closed_at = now(), counted = $3 where tenant_id = $1 and id = $2 and closed_at is null returning expected, counted",
    [tenant.id, sessionId, counted.data]));
  if (!s) return { error: "This drawer has been closed already." };
  refresh();
  const v = Number(s.counted) - Number(s.expected);
  const money = (x: number) => formatPrice(Math.abs(x), tenant.currency);
  return { ok: `Drawer closed. ${v === 0 ? "The count matches." : `${money(v)} ${v > 0 ? "over" : "short"}.`}` };
}
