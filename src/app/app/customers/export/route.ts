import { requirePermission } from "@/lib/auth/server";
import { withUser } from "@/lib/db";

/** Quoted CSV cell; a leading = + - @ gets a ' so spreadsheet apps don't run it as a formula (E.164 phones are safe). */
const cell = (v: unknown) => {
  const s = v == null ? "" : String(v);
  return `"${(/^[=+\-@\t\r]/.test(s) && !/^\+\d+$/.test(s) ? `'${s}` : s).replaceAll('"', '""')}"`;
};

/** FR-48: customers as CSV. */
export async function GET() {
  const { user, tenant } = await requirePermission("customers:export");
  // ponytail: built in memory; stream with a cursor if a salon ever has 100k+ customers.
  const rows = await withUser(user.id, async (c) => (await c.query(
    `select c.name, c.email, c.phone, c.notes, c.created_at,
            count(*) filter (where b.status = 'completed') visits,
            coalesce(sum(b.price) filter (where b.status = 'completed'), 0) total_spent,
            count(*) filter (where b.status = 'no_show') no_shows
       from customers c left join bookings b on b.tenant_id = c.tenant_id and b.customer_id = c.id
      where c.tenant_id = $1 and c.anonymised_at is null group by c.id order by c.name`, [tenant.id])).rows);
  const header = ["name", "email", "phone", "notes", "created_at", "visits", "total_spent", "no_shows"];
  const csv = [header, ...rows.map((r) => header.map((h) => (h === "created_at" ? r[h].toISOString() : r[h])))]
    .map((line) => line.map(cell).join(",")).join("\r\n");
  return new Response(`﻿${csv}\r\n`, { // BOM so Excel reads UTF-8 names correctly
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${tenant.slug}-customers.csv"`,
      "cache-control": "private, no-store",
    },
  });
}
