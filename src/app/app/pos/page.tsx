import Link from "next/link";
import { redirect } from "next/navigation";
import { z } from "zod";
import { PageHeader, Panel } from "@/components/page-header";
import { requireFeaturePermission } from "@/lib/auth/server";
import { formatPhone } from "@/lib/country";
import { withUser } from "@/lib/db";
import { formatPrice, formatTime } from "@/lib/format";
import { Alerts, StatusPill } from "../bookings/status";
import { CartForm } from "./cart";
import { waitingToPay, type Waiting } from "./data";

/**
 * 1.42-1.47: checkout, with products from §8. ?appointment=id starts from the visit's services, staff and prices; ?customer=id is a sale for a client
 * (so part can go on their balance); neither is a walk-in sale.
 */
export default async function CheckoutPage({ searchParams }: PageProps<"/app/pos">) {
  const { user, tenant, can, hasFeature } = await requireFeaturePermission("pos", "sales:create", "sales:view", "cash:close"); // any POS tab
  if (!can("sales:create")) redirect(can("sales:view") ? "/app/pos/sales" : "/app/pos/cash");
  const sp = await searchParams;
  const appointmentId = z.uuid().safeParse(sp.appointment).data ?? null;
  const desk = !sp.appointment && !sp.customer; // plain POS entry: offer today's visits waiting to pay
  const data = await withUser(user.id, async (c) => {
    const [{ rows: [t] }, { rows: services }, { rows: levelPrices }, { rows: staff }, { rows: visit }, { rows: [sold] }, { rows: products }, waiting, { rows: [drawer] }] = await Promise.all([
      c.query("select prices_include_tax, discount_limit_pct::float8 limit_pct from tenants where id = $1", [tenant.id]),
      c.query(
        `select v.id, v.name, v.price, v.price_from, coalesce(r.rate, 0)::float8 rate,
                case when v.is_addon then 'Add-ons' else sc.name end category from services v
           left join service_categories sc on sc.tenant_id = v.tenant_id and sc.id = v.category_id
           left join tax_rates r on r.tenant_id = v.tenant_id and r.id = v.tax_rate_id
          where v.tenant_id = $1 order by v.is_addon, sc.sort_order nulls last, v.sort_order, v.name`, [tenant.id]),
      c.query("select service_id, level_id, price from service_level_prices where tenant_id = $1", [tenant.id]),
      c.query("select id, name, level_id from staff where tenant_id = $1 and is_active order by sort_order, name", [tenant.id]),
      c.query(
        `select b.id, b.service_id, b.staff_id, b.price, a.customer_id from bookings b
           join appointments a on a.tenant_id = b.tenant_id and a.id = b.appointment_id
          where b.tenant_id = $1 and b.appointment_id = $2 and b.status not in ('cancelled','no_show')
            and not (b.status in ('booked','confirmed') and (b.start_at at time zone $3)::date < (now() at time zone $3)::date)
          order by b.start_at`,
        [tenant.id, appointmentId, tenant.timezone]),
      c.query("select id from sales where tenant_id = $1 and appointment_id = $2 and status <> 'void'", [tenant.id, appointmentId]),
      // 1.43, 1.62: retail products only; professional stock isn't sold.
      c.query(
        `select p.id, p.name, p.brand, p.sku, p.barcode, p.price, p.retail_stock, coalesce(r.rate, 0)::float8 rate from products p
           left join tax_rates r on r.tenant_id = p.tenant_id and r.id = p.tax_rate_id
          where p.tenant_id = $1 and p.is_active and p.usage <> 'professional' order by p.name`, [tenant.id]),
      desk ? waitingToPay(c, tenant.id, tenant.timezone) : [],
      hasFeature("cash_drawer")
        ? c.query("select exists (select 1 from cash_sessions where tenant_id = $1 and closed_at is null) open", [tenant.id])
        : Promise.resolve({ rows: [{ open: true }] }),
    ]);
    const customerId = visit[0]?.customer_id ?? z.uuid().safeParse(sp.customer).data ?? null;
    const [{ rows: [customer] }, { rows: customers }] = await Promise.all([
      c.query(
        `select c.id, c.name, c.alerts,
                coalesce((select sum(sale_owed(s)) from sales s where s.tenant_id = c.tenant_id and s.customer_id = c.id and s.status in ('paid','part_paid')), 0)::float8 owed
           from customers c where c.tenant_id = $1 and c.id = $2 and c.anonymised_at is null`, [tenant.id, customerId]),
      !customerId
        ? c.query<{ id: string; name: string; phone: string | null; email: string | null; alerts: string[]; owed: number }>(
            `select c.id, c.name, c.phone, c.email, c.alerts,
                    coalesce((select sum(sale_owed(s)) from sales s where s.tenant_id = c.tenant_id and s.customer_id = c.id and s.status in ('paid','part_paid')), 0)::float8 owed
               from customers c where c.tenant_id = $1 and c.anonymised_at is null order by c.name limit 500`,
            [tenant.id],
          )
        : Promise.resolve({ rows: [] }),
    ]);
    return { t, services, levelPrices, staff, visit, sold, customer, customers, products, waiting, drawerOpen: Boolean(drawer?.open) };
  });
  if (data.sold) redirect(`/app/pos/sales/${data.sold.id}`);
  if (appointmentId && !data.visit.length) {
    return <Panel><p className="text-muted-foreground">This visit has nothing to check out (it doesn&apos;t exist, or every service was cancelled).</p></Panel>;
  }

  return (
    <Panel fill className="grid gap-4">
      <PageHeader
        title={appointmentId ? "Check out visit" : "New sale"}
        description={data.customer
          ? <>For <Link href={`/app/customers/${data.customer.id}`} className="font-medium text-foreground hover:underline">{data.customer.name}</Link></>
          : "Bookings are paid here after the treatment: pick the visit below. Someone without a booking? Add their services to the bill."}
      />
      {data.customer && <Alerts alerts={data.customer.alerts} />}
      {data.customer && Number(data.customer.owed) > 0 && (
        <p role="status" className="rounded-xl border border-amber-300/80 bg-amber-50 px-4 py-2.5 text-sm text-amber-950">
          <strong className="font-semibold">Outstanding balance: {formatPrice(data.customer.owed, tenant.currency)}</strong> from previous visits or fees — collect it on{" "}
          <Link href={`/app/customers/${data.customer.id}`} className="font-medium underline">their profile</Link> or{" "}
          <Link href="/app/pos/sales?owed=1" className="font-medium underline">Sales → Owed</Link>.
        </p>
      )}
      {desk && <Visits waiting={data.waiting} timezone={tenant.timezone} currency={tenant.currency} />}
      <CartForm
        key={appointmentId ?? "new"} // its state starts from `visit`: a new visit needs a fresh bill
        currency={tenant.currency}
        inclusive={data.t.prices_include_tax}
        limitPct={data.t.limit_pct}
        can={{ discount: can("sales:discount") && hasFeature("discounts"), overLimit: can("sales:discount-over-limit") && hasFeature("discounts"), price: can("prices:update") }}
        giftCards={hasFeature("gift_cards")}
        drawerOpen={!hasFeature("cash_drawer") || data.drawerOpen}
        services={data.services}
        products={hasFeature("inventory") ? data.products : []}
        levelPrices={data.levelPrices}
        staff={data.staff}
        customers={data.customers}
        appointmentId={appointmentId}
        customerId={data.customer?.id ?? null}
        visit={data.visit.map((b) => ({ bookingId: b.id, serviceId: b.service_id, staffId: b.staff_id, price: b.price }))}
      />
    </Panel>
  );
}

/**
 * Visits to check out: today's bookings, done or still to come (a booking only reserves the time; it's paid here after
 * the treatment), then any from the last week that was never paid. Each opens the visit's bill.
 */
function Visits({ waiting, timezone, currency }: { waiting: Waiting[]; timezone: string; currency: string }) {
  if (!waiting.length) return <p className="text-sm text-muted-foreground">No bookings left to check out today.</p>;
  const row = (w: Waiting) => (
    <li key={w.id}>
      <Link href={`/app/pos?appointment=${w.id}`}
        className="grid grid-cols-[4.5rem_minmax(0,1fr)_auto] items-center gap-x-3 rounded-xl bg-muted/50 px-3 py-2 transition-colors hover:bg-muted">
        <span className="text-sm tabular-nums text-muted-foreground">
          {w.earlier ? w.start_at.toLocaleDateString("en", { timeZone: timezone, day: "numeric", month: "short" }) : formatTime(w.start_at, timezone)}
        </span>
        <span className="min-w-0">
          <span className="font-medium">{w.customer ?? "Walk-in"}</span>
          {w.phone && <span className="ml-2 text-sm text-muted-foreground">{formatPhone(w.phone)}</span>}
          <span className="block truncate text-sm text-muted-foreground">{w.lines}</span>
        </span>
        <span className="flex items-center gap-3">
          <StatusPill status={w.status} className="max-sm:hidden" />
          <span className="tabular-nums">{formatPrice(w.total, currency)}</span>
        </span>
      </Link>
    </li>
  );
  const today = waiting.filter((w) => !w.earlier);
  const earlier = waiting.filter((w) => w.earlier);
  return (
    <div className="grid max-h-80 gap-4 overflow-y-auto">
      {today.length > 0 && (
        <section className="grid gap-2">
          <h2 className="font-medium">Today&apos;s bookings to check out</h2>
          <ul className="grid gap-1">{today.map(row)}</ul>
        </section>
      )}
      {earlier.length > 0 && (
        <section className="grid gap-2">
          <h2 className="font-medium">Earlier visits not paid</h2>
          <p className="-mt-1 text-sm text-muted-foreground">From the last week. Check them out, or mark them no-show on the calendar.</p>
          <ul className="grid gap-1">{earlier.map(row)}</ul>
        </section>
      )}
    </div>
  );
}
