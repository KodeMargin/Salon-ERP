import { requireFeaturePermission } from "@/lib/auth/server";
import { csvResponse } from "@/lib/csv";
import { withUser } from "@/lib/db";

/** FR-48: customers as CSV. */
export async function GET() {
  const { user, tenant } = await requireFeaturePermission("customer_export", "customers:export");
  // ponytail: built in memory; stream with a cursor if a salon ever has 100k+ customers.
  const rows = await withUser(user.id, async (c) => (await c.query(
    `select c.name, c.email, c.phone, c.birthday::text birthday, c.gender, c.source, array_to_string(c.tags, ', ') tags, unseal(c.notes) notes, c.created_at,
            (select string_agg(channel, ', ' order by channel) from customer_consents x where x.customer_id = c.id) marketing_consent,
            count(*) filter (where b.status = 'completed') visits,
            coalesce(sum(b.price) filter (where b.status = 'completed'), 0) total_spent,
            count(*) filter (where b.status = 'no_show') no_shows
       from customers c left join bookings b on b.tenant_id = c.tenant_id and b.customer_id = c.id
      where c.tenant_id = $1 and c.anonymised_at is null group by c.id order by c.name`, [tenant.id])).rows);
  const header = ["name", "email", "phone", "birthday", "gender", "source", "tags", "notes", "marketing_consent", "created_at", "visits", "total_spent", "no_shows"];
  return csvResponse(`${tenant.slug}-customers.csv`, [header, ...rows.map((r) => header.map((h) => (h === "created_at" ? r[h].toISOString() : r[h])))]);
}
