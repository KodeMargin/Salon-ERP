import { z } from "zod";
import { addDays, localDate } from "@/lib/availability";
import type { Db } from "@/lib/db";

/** ?from=&to=&staff= → the period (salon dates, both included; max 366 days, this month so far by default) and an optional staff member. */
export function reportFilter(sp: Record<string, string | string[] | undefined>, timezone: string) {
  const today = localDate(new Date(), timezone);
  const date = (v: unknown) => z.iso.date().safeParse(v).data;
  const from = date(sp.from) ?? `${today.slice(0, 8)}01`;
  const rawTo = date(sp.to) ?? today;
  const maxTo = addDays(from, 365);
  const to = rawTo < from ? from : rawTo > maxTo ? maxTo : rawTo;
  return { from, to, staff: z.uuid().safeParse(sp.staff).data ?? null };
}
export type ReportFilter = ReturnType<typeof reportFilter>;

// Sales of the period that count: not voided. Refunded lines earn nothing; tips stay (they aren't refunded, 1.48).
const SALES = `select id, number, created_at from sales where tenant_id = $1 and status <> 'void'
                 and created_at >= $2::timestamp at time zone $4 and created_at < ($3::date + 1)::timestamp at time zone $4`;

/** 1.58: per staff member, takings (after discounts, before tax), services done, commission kept on the lines, and tips. */
export async function commissionReport(db: Db, tenantId: string, timezone: string, f: ReportFilter) {
  const args = [tenantId, f.from, f.to, timezone, f.staff];
  const [{ rows: staff }, { rows: lines }, { rows: tipLines }] = await Promise.all([
    db.query(
      `with s as (${SALES}),
            l as (select l.staff_id, coalesce(sum(l.quantity) filter (where l.kind = 'service'), 0)::int services,
                         coalesce(sum(l.total - l.tax) filter (where l.kind = 'service'), 0) service_sales,
                         coalesce(sum(l.total - l.tax) filter (where l.kind = 'product'), 0) retail_sales,
                         coalesce(sum(l.commission), 0) commission
                    from sale_lines l join s on s.id = l.sale_id where l.refund_id is null and l.staff_id is not null group by l.staff_id),
            t as (select t.staff_id, sum(t.amount) tips from tips t join s on s.id = t.sale_id group by t.staff_id)
       select st.id, st.name, coalesce(l.services, 0) services, coalesce(l.service_sales, 0) service_sales, coalesce(l.retail_sales, 0) retail_sales,
              coalesce(l.commission, 0) commission, coalesce(t.tips, 0) tips
         from staff st left join l on l.staff_id = st.id left join t on t.staff_id = st.id
        where st.tenant_id = $1 and ($5::uuid is null or st.id = $5) and (st.is_active or l.staff_id is not null or t.staff_id is not null)
        order by st.sort_order, st.name`, args),
    // One staff member: every line behind their figures.
    f.staff ? db.query(
      `with s as (${SALES})
       select s.id sale_id, s.number, s.created_at, l.kind, l.name, l.quantity, l.total - l.tax net, l.commission
         from sale_lines l join s on s.id = l.sale_id where l.refund_id is null and l.staff_id = $5
        order by s.created_at, l.position`, args) : { rows: [] },
    f.staff ? db.query(
      `with s as (${SALES})
       select s.id sale_id, s.number, s.created_at, t.amount
         from tips t join s on s.id = t.sale_id where t.staff_id = $5
        order by s.created_at`, args) : { rows: [] },
  ]);
  return { staff, lines, tipLines };
}
