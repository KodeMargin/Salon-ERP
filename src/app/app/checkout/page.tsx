import Link from "next/link";
import { redirect } from "next/navigation";
import { z } from "zod";
import { PageHeader, Panel } from "@/components/page-header";
import { requirePermission } from "@/lib/auth/server";
import { withUser } from "@/lib/db";
import { formatPrice, formatTime } from "@/lib/format";
import { Alerts } from "../bookings/status";
import { CartForm } from "./cart";

/**
 * 1.42–1.47: checkout, with products from §8. ?appointment=id starts from the visit's services, staff and prices; ?customer=id is a sale for a client
 * (so part can go on their balance); neither is a walk-in sale.
 */
export default async function CheckoutPage({ searchParams }: PageProps<"/app/checkout">) {
  const { user, tenant, can } = await requirePermission("sales:create");
  const sp = await searchParams;
  const appointmentId = z.uuid().safeParse(sp.appointment).data ?? null;
  const desk = !sp.appointment && !sp.customer; // plain POS entry: offer today's visits waiting to pay
  const data = await withUser(user.id, async (c) => {
    const [{ rows: [t] }, { rows: services }, { rows: levelPrices }, { rows: staff }, { rows: visit }, { rows: [sold] }, { rows: products }, { rows: waiting }] = await Promise.all([
      c.query("select prices_include_tax, discount_limit_pct::float8 limit_pct from tenants where id = $1", [tenant.id]),
      c.query(
        `select v.id, v.name, v.price, v.price_from, coalesce(r.rate, 0)::float8 rate from services v
           left join service_categories sc on sc.tenant_id = v.tenant_id and sc.id = v.category_id
           left join tax_rates r on r.tenant_id = v.tenant_id and r.id = v.tax_rate_id
          where v.tenant_id = $1 order by v.is_addon, sc.sort_order nulls last, v.sort_order, v.name`, [tenant.id]),
      c.query("select service_id, level_id, price from service_level_prices where tenant_id = $1", [tenant.id]),
      c.query("select id, name, level_id from staff where tenant_id = $1 and is_active order by sort_order, name", [tenant.id]),
      c.query(
        `select b.id, b.service_id, b.staff_id, b.price, a.customer_id from bookings b
           join appointments a on a.tenant_id = b.tenant_id and a.id = b.appointment_id
          where b.tenant_id = $1 and b.appointment_id = $2 and b.status not in ('cancelled','no_show') order by b.start_at`,
        [tenant.id, appointmentId]),
      c.query("select id from sales where tenant_id = $1 and appointment_id = $2 and status <> 'void'", [tenant.id, appointmentId]),
      // 1.43, 1.62: retail products only; professional stock isn't sold.
      c.query(
        `select p.id, p.name, p.price, p.retail_stock, coalesce(r.rate, 0)::float8 rate from products p
           left join tax_rates r on r.tenant_id = p.tenant_id and r.id = p.tax_rate_id
          where p.tenant_id = $1 and p.is_active and p.usage <> 'professional' order by p.name`, [tenant.id]),
      // Today's visits that have started (arrived or later) and have no live sale; same rule as sales_appointment_once.
      desk ? c.query(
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
          order by min(b.start_at)`, [tenant.id, tenant.timezone]) : { rows: [] },
    ]);
    const customerId = visit[0]?.customer_id ?? z.uuid().safeParse(sp.customer).data ?? null;
    const { rows: [customer] } = await c.query(
      "select id, name, alerts from customers where tenant_id = $1 and id = $2 and anonymised_at is null", [tenant.id, customerId]);
    return { t, services, levelPrices, staff, visit, sold, customer, products, waiting };
  });
  if (data.sold) redirect(`/app/sales/${data.sold.id}`);
  if (appointmentId && !data.visit.length) {
    return <Panel><p className="text-muted-foreground">This visit has nothing to check out (it doesn&apos;t exist, or every service was cancelled).</p></Panel>;
  }

  return (
    <Panel className="grid gap-4">
      <PageHeader
        title={appointmentId ? "Check out visit" : "New sale"}
        back={{ href: "/app/sales", label: "Sales" }}
        description={data.customer
          ? <>For <Link href={`/app/customers/${data.customer.id}`} className="font-medium text-foreground hover:underline">{data.customer.name}</Link></>
          : "Walk-in sale. To put part of a bill on a client's balance, start the sale from their profile."}
      />
      {data.customer && <Alerts alerts={data.customer.alerts} />}
      {data.waiting.length > 0 && (
        <section className="grid gap-2">
          <h2 className="font-medium">Waiting to pay</h2>
          <ul className="grid gap-1">
            {data.waiting.map((w) => (
              <li key={w.id}>
                <Link href={`/app/checkout?appointment=${w.id}`} className="flex items-baseline gap-3 rounded-lg border px-3 py-2 hover:bg-muted">
                  <span className="font-medium">{w.customer ?? "Walk-in"}</span>
                  <span className="text-sm text-muted-foreground">{formatTime(w.start_at, tenant.timezone)} · {w.lines}</span>
                  <span className="ml-auto tabular-nums">{formatPrice(w.total, tenant.currency)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      <CartForm
        currency={tenant.currency}
        inclusive={data.t.prices_include_tax}
        limitPct={data.t.limit_pct}
        can={{ discount: can("sales:discount"), overLimit: can("sales:discount-over-limit"), price: can("prices:update") }}
        services={data.services}
        products={data.products}
        levelPrices={data.levelPrices}
        staff={data.staff}
        appointmentId={appointmentId}
        customerId={data.customer?.id ?? null}
        visit={data.visit.map((b) => ({ bookingId: b.id, serviceId: b.service_id, staffId: b.staff_id, price: b.price }))}
      />
    </Panel>
  );
}
