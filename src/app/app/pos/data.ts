import type { Db } from "@/lib/db";

/**
 * status: the furthest any of its services got (booked … completed). started: marked arrived or later, or its start time
 * has passed (many salons never tap Arrived). earlier: from a day before today.
 */
export type Waiting = {
  id: string; customer: string | null; phone: string | null; start_at: Date; total: string; lines: string;
  status: string; started: boolean; earlier: boolean;
};

/**
 * Visits with no live sale, for the till: every visit today (salon time), done or still to come, and any from the last
 * 7 days that was never checked out. A booking only reserves the time; the visit is paid at the till after the
 * treatment. Same rule as the sales_appointment_once index, so a voided sale puts the visit back on the list.
 */
export async function waitingToPay(c: Db, tenantId: string, timezone: string): Promise<Waiting[]> {
  const { rows } = await c.query(
    `select a.id, c.name customer, c.phone, min(b.start_at) start_at, sum(b.price) total,
            string_agg(v.name || coalesce(' with ' || s.name, ''), ', ' order by b.start_at) lines,
            (array_agg(b.status order by array_position(array['booked','confirmed','arrived','in_service','completed'], b.status) desc))[1] status,
            bool_or(b.status in ('arrived','in_service','completed') or b.start_at <= now()) started,
            (min(b.start_at) at time zone $2)::date < (now() at time zone $2)::date earlier
       from appointments a
       join bookings b on b.tenant_id = a.tenant_id and b.appointment_id = a.id and b.status not in ('cancelled','no_show')
        and not (b.status in ('booked','confirmed') and (b.start_at at time zone $2)::date < (now() at time zone $2)::date)
       join services v on v.tenant_id = b.tenant_id and v.id = b.service_id
       left join staff s on s.tenant_id = b.tenant_id and s.id = b.staff_id
       left join customers c on c.tenant_id = a.tenant_id and c.id = a.customer_id
      where a.tenant_id = $1
        and (b.start_at at time zone $2)::date between (now() at time zone $2)::date - 7 and (now() at time zone $2)::date
        and not exists (select 1 from sales x where x.tenant_id = a.tenant_id and x.appointment_id = a.id and x.status <> 'void')
      group by a.id, c.name, c.phone
      order by min(b.start_at)`, [tenantId, timezone]);
  return rows;
}
