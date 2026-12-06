import type { Db } from "@/lib/db";

export type Waiting = { id: string; customer: string | null; start_at: Date; total: string; lines: string };

/**
 * Today's visits (salon time) that have started (arrived or later) and have no live sale: the desk's "waiting to pay"
 * list. Same rule as the sales_appointment_once index, so a voided sale puts the visit back on the list.
 */
export async function waitingToPay(c: Db, tenantId: string, timezone: string): Promise<Waiting[]> {
  const { rows } = await c.query(
    `select a.id, c.name customer, min(b.start_at) start_at, sum(b.price) total,
            string_agg(v.name || coalesce(' with ' || s.name, ''), ', ' order by b.start_at) lines
       from appointments a
       join bookings b on b.tenant_id = a.tenant_id and b.appointment_id = a.id and b.status not in ('cancelled','no_show')
       join services v on v.tenant_id = b.tenant_id and v.id = b.service_id
       left join staff s on s.tenant_id = b.tenant_id and s.id = b.staff_id
       left join customers c on c.tenant_id = a.tenant_id and c.id = a.customer_id
      where a.tenant_id = $1 and (b.start_at at time zone $2)::date = (now() at time zone $2)::date
        and not exists (select 1 from sales x where x.tenant_id = a.tenant_id and x.appointment_id = a.id and x.status <> 'void')
      group by a.id, c.name
     having bool_or(b.status in ('arrived','in_service','completed'))
      order by min(b.start_at)`, [tenantId, timezone]);
  return rows;
}
