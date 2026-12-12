import { forbidden } from "next/navigation";
import type { Permission } from "@/lib/auth/permissions";
import { requireFeaturePermission } from "@/lib/auth/server";
import { type Db, withUser } from "@/lib/db";
import { PAYMENT_METHOD } from "@/lib/email";
import type { Feature } from "@/lib/features";
import { formatDay, formatPrice } from "@/lib/format";
import { STATUS_LABEL } from "../bookings/status";
import { commissionReport, type ReportFilter, reportFilter } from "../commission/data";

/** How a column is shown on the page; the CSV gets the raw value. Money, hours and counts get a total row. */
export type Col = { key: string; label: string; kind?: "money" | "pct" | "hours" | "count" | "date" | "month"; noTotal?: boolean };
/**
 * One table of a report. The page only: `bar` draws each row's share of that column under the row's label,
 * `trend` charts that column over the period (rows keyed by a `day` date), `wide` takes the full width.
 */
export type Section = {
  title: string; note?: string; cols: Col[]; rows: Record<string, unknown>[]; total?: boolean;
  bar?: string; trend?: string; wide?: boolean;
};
/** A headline figure over a report: what someone should see first. */
export type Kpi = { label: string; value: number | string | null; kind?: Col["kind"]; hint?: string };
type Ctx = { db: Db; tenantId: string; timezone: string; f: ReportFilter; can: (p: Permission) => boolean; hasFeature: (f: Feature) => boolean };

// Every query gets [tenant, from, to, timezone, staff]: salon dates, both included. Postgres refuses unused parameters,
// so each query is sent the ones up to the highest $n it uses.
const query = async ({ db, tenantId, timezone, f }: Ctx, sql: string) => {
  const n = Math.max(...[...sql.matchAll(/\$(\d)/g)].map((m) => Number(m[1])));
  return (await db.query(sql, [tenantId, f.from, f.to, timezone, f.staff].slice(0, n))).rows;
};
const IN_PERIOD = (col: string) => `${col} >= $2::timestamp at time zone $4 and ${col} < ($3::date + 1)::timestamp at time zone $4`;

// Sale lines that count, like the commission report (1.58): sales not voided, lines not refunded, by the day of sale.
// ponytail: a refund comes off the sale's own day, not the day it was given; add a refund-date view if a tax filing needs it.
export const LINES = `select l.*, s.customer_id, (s.created_at at time zone $4)::date as day
                 from sale_lines l join sales s on s.tenant_id = l.tenant_id and s.id = l.sale_id
                where s.tenant_id = $1 and s.status <> 'void' and l.refund_id is null and ${IN_PERIOD("s.created_at")}
                  and ($5::uuid is null or l.staff_id = $5)`;

const METHODS = Object.keys(PAYMENT_METHOD);
const byMethod = (amount: string) => METHODS.map((m) => `coalesce(sum(${amount}) filter (where method = '${m}'), 0) ${m}`).join(", ");
const methodCols: Col[] = METHODS.map((m) => ({ key: m, label: PAYMENT_METHOD[m], kind: "money" }));

/**
 * 1.70: booked hours against the hours each active staff member could work: their hours (or the salon's, as in
 * booking.ts) inside opening hours, on days the salon isn't closed, less approved time off and blocked time.
 */
export const OCCUPANCY = `
  with days as (select d::date d from generate_series($2::timestamp, $3::timestamp, interval '1 day') d
                 where not exists (select 1 from closures c where c.tenant_id = $1 and c.date = d::date)),
       st as (select id, name, sort_order from staff where tenant_id = $1 and is_active and ($5::uuid is null or id = $5)),
       opening as (select d, (d + h.open_time) at time zone $4 s, (d + h.close_time) at time zone $4 e
                  from days join business_hours h on h.tenant_id = $1 and h.weekday = extract(dow from d)),
       hours as (select st.id staff_id, d, (d + h.start_time) at time zone $4 s, (d + h.end_time) at time zone $4 e
                   from st cross join days join staff_hours h on h.tenant_id = $1 and h.staff_id = st.id and h.weekday = extract(dow from d)
                 union all
                 select st.id, o.d, o.s, o.e from st cross join opening o
                  where not exists (select 1 from staff_hours h where h.tenant_id = $1 and h.staff_id = st.id)),
       work as (select h.staff_id, range_agg(tstzrange(greatest(h.s, o.s), least(h.e, o.e))) w
                  from hours h join opening o on o.d = h.d and greatest(h.s, o.s) < least(h.e, o.e) group by h.staff_id),
       away as (select st.id staff_id, range_agg(tstzrange(x.start_at, x.end_at)) w
                  from st join (select staff_id, start_at, end_at from staff_time_off where tenant_id = $1 and status = 'approved'
                                union all select staff_id, start_at, end_at from blocks where tenant_id = $1) x
                    on (x.staff_id = st.id or x.staff_id is null)
                   and x.start_at < ($3::date + 1)::timestamp at time zone $4 and x.end_at > $2::timestamp at time zone $4
                 group by st.id),
       avail as (select work.staff_id, sum(extract(epoch from upper(r) - lower(r))) / 3600 h
                   from work left join away using (staff_id), unnest(work.w - coalesce(away.w, '{}'::tstzmultirange)) r
                  group by work.staff_id),
       booked as (select b.staff_id, sum(extract(epoch from b.end_at - b.start_at)) / 3600 h
                    from bookings b join st on st.id = b.staff_id
                   where b.tenant_id = $1 and b.status not in ('cancelled','no_show') and ${IN_PERIOD("b.start_at")}
                   group by b.staff_id)
  select st.id, st.name, coalesce(booked.h, 0)::float8 booked, coalesce(avail.h, 0)::float8 available
    from st left join avail on avail.staff_id = st.id left join booked on booked.staff_id = st.id
   order by st.sort_order, st.name`;

/** 1.74: each client seen in the period (visits, staff filter) and whether their first visit ever falls in it. */
export const VISITS = `
  v as (select customer_id, appointment_id, staff_id, start_at from bookings where tenant_id = $1 and status not in ('cancelled','no_show')),
  f as (select customer_id, min(start_at) first_at from v group by customer_id),
  p as (select v.customer_id, count(distinct v.appointment_id)::int visits, f.first_at >= $2::timestamp at time zone $4 is_new
          from v join f using (customer_id) where ${IN_PERIOD("v.start_at")} and ($5::uuid is null or v.staff_id = $5)
         group by v.customer_id, f.first_at)`;

const sum = (rows: Record<string, unknown>[], key: string) => rows.reduce((a, r) => a + Number(r[key] ?? 0), 0);
const ratio = (a: number, b: number) => (b ? a / b : null);

/** about: the question the report answers, in plain words. summary: its headline figures, from the sections' own rows. */
export const REPORTS: Record<string, {
  label: string; about: string; perm: Permission; feature?: Feature; staff: boolean;
  run: (c: Ctx) => Promise<Section[]>; summary: (s: Section[]) => Kpi[];
}> = {
  // 1.71
  sales: {
    label: "Sales", about: "What you sold, who sold it, and how customers paid.", perm: "reports:sales", feature: "pos", staff: true,
    run: async (c) => {
      const [days, items, staff, pays] = await Promise.all([
        query(c, `with l as (${LINES}) select day::text, count(distinct sale_id)::int sales, sum(total - tax) net, sum(tax) tax, sum(total) gross
                    from l group by day order by day`),
        query(c, `with l as (${LINES}) select initcap(replace(kind, '_', ' ')) kind, name, sum(quantity)::int quantity,
                         sum(total - tax) net, sum(tax) tax, sum(total) gross from l group by kind, name order by net desc, name`),
        query(c, `with l as (${LINES}) select coalesce(st.name, 'No staff') staff, sum(l.quantity)::int quantity, sum(l.total - l.tax) net, sum(l.total) gross
                    from l left join staff st on st.tenant_id = l.tenant_id and st.id = l.staff_id
                   group by st.id, st.name order by net desc`),
        query(c, `select method, coalesce(sum(amount) filter (where amount > 0), 0) received, coalesce(-sum(amount) filter (where amount < 0), 0) refunded,
                         sum(amount) net from payments where tenant_id = $1 and ${IN_PERIOD("created_at")} group by method order by method`),
      ]);
      const money = (key: string, label: string): Col => ({ key, label, kind: "money" });
      const sums = [money("net", "Before tax"), money("tax", "Tax"), money("gross", "With tax")];
      return [
        { title: "By day", note: "After discounts. Refunded lines and voided sales don't count.", total: true, trend: "net", wide: true,
          cols: [{ key: "day", label: "Day", kind: "date" }, { key: "sales", label: "Sales", kind: "count" }, ...sums], rows: days },
        { title: "By service and product", total: true, bar: "net",
          cols: [{ key: "name", label: "Item" }, { key: "kind", label: "Kind" }, { key: "quantity", label: "Sold", kind: "count" }, ...sums], rows: items },
        { title: "By staff", total: true, bar: "net",
          cols: [{ key: "staff", label: "Staff" }, { key: "quantity", label: "Items", kind: "count" }, money("net", "Before tax"), money("gross", "With tax")], rows: staff },
        { title: "By payment method", note: "Money taken and paid back in the period, by the day it moved, for every staff member.", total: true, bar: "net",
          cols: [{ key: "method", label: "Method" }, money("received", "Received"), money("refunded", "Refunded"), money("net", "Net")],
          rows: pays.map((r) => ({ ...r, method: PAYMENT_METHOD[r.method] ?? r.method })) },
      ];
    },
    summary: ([days, , , pays]) => {
      const net = sum(days.rows, "net"), count = sum(days.rows, "sales");
      return [
        { label: "Sales before tax", value: net, kind: "money", hint: `${count} ${count === 1 ? "sale" : "sales"}, after discounts` },
        { label: "Average sale", value: ratio(net, count), kind: "money", hint: "Before tax" },
        { label: "Tax collected", value: sum(days.rows, "tax"), kind: "money" },
        { label: "Money received", value: sum(pays.rows, "net"), kind: "money", hint: "All payments, less refunds" },
      ];
    },
  },
  // 1.72
  staff: {
    label: "Staff", about: "How much each person sold, earned in tips, and how busy their diary was.", perm: "reports:sales", feature: "staff", staff: true,
    run: async (c) => {
      const [{ staff }, occ] = await Promise.all([commissionReport(c.db, c.tenantId, c.timezone, c.f), query(c, OCCUPANCY)]);
      const hours = new Map(occ.map((o) => [o.id, o]));
      const rows = staff.map((s) => {
        const o = hours.get(s.id);
        return { ...s, sales: Number(s.service_sales) + Number(s.retail_sales), booked: o?.booked ?? 0, available: o?.available ?? 0,
                 occupancy: o?.available ? o.booked / o.available : null };
      });
      return [{
        title: "Staff performance", total: true, bar: "sales", wide: true,
        note: "Sales after discounts and before tax. Occupancy: booked hours out of the hours they could work, less time off.",
        cols: [
          { key: "name", label: "Staff" }, { key: "services", label: "Services", kind: "count" },
          { key: "service_sales", label: "Service sales", kind: "money" }, { key: "retail_sales", label: "Retail sales", kind: "money" },
          { key: "sales", label: "Total sales", kind: "money" },
          ...(c.can("commission:manage") && c.hasFeature("commission") ? [{ key: "commission", label: "Commission", kind: "money" } as Col] : []),
          { key: "tips", label: "Tips", kind: "money" }, { key: "booked", label: "Booked", kind: "hours" },
          { key: "available", label: "Available", kind: "hours" }, { key: "occupancy", label: "Occupancy", kind: "pct" },
        ],
        rows,
      }];
    },
    summary: ([s]) => {
      const top = [...s.rows].sort((a, b) => Number(b.sales) - Number(a.sales))[0];
      return [
        { label: "Total sales", value: sum(s.rows, "sales"), kind: "money", hint: "Services and retail, before tax" },
        { label: "Top seller", value: top && Number(top.sales) > 0 ? String(top.name) : null, hint: top && Number(top.sales) > 0 ? "Most sales in the period" : undefined },
        { label: "Occupancy", value: ratio(sum(s.rows, "booked"), sum(s.rows, "available")), kind: "pct", hint: "Booked hours out of hours available" },
        { label: "Tips", value: sum(s.rows, "tips"), kind: "money" },
      ];
    },
  },
  // 1.73
  appointments: {
    label: "Appointments", about: "How many visits were booked, where they came from, and how many fell through.", perm: "reports:view", feature: "bookings", staff: true,
    run: async (c) => {
      const range = `b.tenant_id = $1 and ${IN_PERIOD("b.start_at")} and ($5::uuid is null or b.staff_id = $5)`;
      const [sources, statuses] = await Promise.all([
        query(c, `select a.source, count(distinct a.id)::int visits, count(*)::int services,
                         (count(*) filter (where b.status = 'cancelled'))::float8 / nullif(count(*), 0) cancelled,
                         (count(*) filter (where b.status = 'no_show'))::float8 / nullif(count(*), 0) no_show
                    from bookings b join appointments a on a.tenant_id = b.tenant_id and a.id = b.appointment_id
                   where ${range} group by rollup (a.source) order by a.source nulls last`),
        query(c, `select status, count(*)::int services, count(*)::float8 / (sum(count(*)) over ())::float8 share
                    from bookings b where ${range} group by status order by services desc`),
      ]);
      return [
        { title: "Online and desk", note: "Rates are out of every service booked in the period, by the day of the visit.",
          cols: [{ key: "source", label: "Booked" }, { key: "visits", label: "Visits", kind: "count" }, { key: "services", label: "Services", kind: "count" },
                 { key: "cancelled", label: "Cancelled", kind: "pct" }, { key: "no_show", label: "No-shows", kind: "pct" }],
          rows: sources.filter((r) => r.services).map((r) => ({ ...r, source: r.source === null ? "All" : r.source === "online" ? "Online" : "Desk" })) },
        { title: "By status", total: true, bar: "services",
          cols: [{ key: "status", label: "Status" }, { key: "services", label: "Services", kind: "count" }, { key: "share", label: "Share", kind: "pct" }],
          rows: statuses.map((r) => ({ ...r, status: STATUS_LABEL[r.status] ?? r.status })) },
      ];
    },
    summary: ([sources]) => {
      const all = sources.rows.find((r) => r.source === "All"), online = sources.rows.find((r) => r.source === "Online");
      return [
        { label: "Visits", value: all ? Number(all.visits) : 0, kind: "count", hint: all ? `${all.services} services booked` : undefined },
        { label: "Booked online", value: all ? ratio(Number(online?.visits ?? 0), Number(all.visits)) : null, kind: "pct", hint: "Share of visits" },
        { label: "Cancelled", value: all ? Number(all.cancelled) : null, kind: "pct", hint: "Of services booked" },
        { label: "No-shows", value: all ? Number(all.no_show) : null, kind: "pct", hint: "Of services booked" },
      ];
    },
  },
  // 1.74
  clients: {
    label: "Clients", about: "Who came in: new faces, regulars, and your best clients.", perm: "reports:view", feature: "customers", staff: true,
    run: async (c) => {
      const spend = c.can("reports:sales") && c.hasFeature("pos");
      const [split, top] = await Promise.all([
        query(c, `with ${VISITS} select case when is_new then 'New' else 'Returning' end client, count(*)::int clients, sum(visits)::int visits
                    from p group by is_new order by is_new desc`),
        query(c, `with ${VISITS}, l as (${LINES}), s as (select customer_id, sum(total) spend from l where customer_id is not null group by customer_id)
                  select c.name, coalesce(p.visits, 0) visits, coalesce(s.spend, 0) spend
                    from customers c left join p on p.customer_id = c.id left join s on s.customer_id = c.id
                   where c.tenant_id = $1 and c.anonymised_at is null and (p.customer_id is not null or s.customer_id is not null)
                   order by ${spend ? "spend desc, visits desc" : "visits desc"}, c.name limit 20`),
      ]);
      return [
        { title: "New and returning", note: "New: their first visit ever is in this period.", total: true,
          cols: [{ key: "client", label: "Clients" }, { key: "clients", label: "Count", kind: "count" }, { key: "visits", label: "Visits", kind: "count" }],
          rows: split },
        { title: "Top clients", note: spend ? "By spend in the period (with tax), then visits." : "By visits in the period.", bar: spend ? "spend" : "visits",
          cols: [{ key: "name", label: "Client" }, { key: "visits", label: "Visits", kind: "count" },
                 ...(spend ? [{ key: "spend", label: "Spend", kind: "money" } as Col] : [])],
          rows: top },
      ];
    },
    summary: ([split]) => {
      const n = (k: string) => Number(split.rows.find((r) => r.client === k)?.clients ?? 0);
      const clients = sum(split.rows, "clients"), visits = sum(split.rows, "visits");
      return [
        { label: "Clients seen", value: clients, kind: "count" },
        { label: "New clients", value: n("New"), kind: "count", hint: "First visit ever" },
        { label: "Returning", value: n("Returning"), kind: "count" },
        { label: "Visits per client", value: ratio(visits, clients), hint: `${visits} visits in all` },
      ];
    },
  },
  // 1.75
  stock: {
    label: "Stock", about: "What's on the shelf, what it's worth, and what moved in the period.", perm: "reports:sales", feature: "inventory", staff: false,
    run: async (c) => {
      const [onHand, moves] = await Promise.all([
        query(c, `select name, sku, retail_stock, pro_stock, cost, (greatest(retail_stock, 0) + greatest(pro_stock, 0)) * coalesce(cost, 0) value
                    from products where tenant_id = $1 and is_active order by name`),
        query(c, `select p.name, ${["in", "sale", "refund", "adjust"].map((k) => `${k === "sale" ? "-" : ""}coalesce(sum(m.quantity) filter (where m.kind = '${k}'), 0)::int "${k}"`).join(", ")},
                         sum(m.quantity)::int net
                    from stock_movements m join products p on p.tenant_id = m.tenant_id and p.id = m.product_id
                   where m.tenant_id = $1 and ${IN_PERIOD("m.created_at")} group by p.id, p.name order by p.name`),
      ]);
      return [
        { title: "On hand now", note: "Value at cost; stock below zero counts as none.", total: true, bar: "value", wide: true,
          cols: [{ key: "name", label: "Product" }, { key: "sku", label: "SKU" }, { key: "retail_stock", label: "Retail", kind: "count" },
                 { key: "pro_stock", label: "Professional", kind: "count" }, { key: "cost", label: "Cost", kind: "money", noTotal: true }, { key: "value", label: "Value", kind: "money" }],
          rows: onHand },
        { title: "Movements in the period", total: true, wide: true,
          cols: [{ key: "name", label: "Product" }, { key: "in", label: "Stock in", kind: "count" }, { key: "sale", label: "Sold", kind: "count" },
                 { key: "refund", label: "Returned", kind: "count" }, { key: "adjust", label: "Adjusted", kind: "count" }, { key: "net", label: "Change", kind: "count" }],
          rows: moves },
      ];
    },
    summary: ([onHand, moves]) => [
      { label: "Stock value", value: sum(onHand.rows, "value"), kind: "money", hint: "At cost" },
      { label: "Products", value: onHand.rows.length, kind: "count", hint: "Active" },
      { label: "Units on hand", value: onHand.rows.reduce((a, r) => a + Math.max(Number(r.retail_stock), 0) + Math.max(Number(r.pro_stock), 0), 0), kind: "count" },
      { label: "Units sold", value: sum(moves.rows, "sale"), kind: "count", hint: "In the period" },
    ],
  },
  // 1.76
  tax: {
    label: "Tax", about: "The tax you collected, by month and rate, ready for your return.", perm: "reports:sales", feature: "pos", staff: false,
    run: async (c) => [{
      title: "Tax collected", note: "By month and rate, from each line's rate when sold. Refunded lines and voided sales don't count.", total: true, wide: true,
      cols: [{ key: "month", label: "Month", kind: "month" }, { key: "rate", label: "Rate" }, { key: "net", label: "Before tax", kind: "money" },
             { key: "tax", label: "Tax", kind: "money" }, { key: "gross", label: "With tax", kind: "money" }],
      rows: await query(c, `with l as (${LINES}) select to_char(day, 'YYYY-MM') as month, trim_scale(tax_rate)::text || '%' rate,
                                   sum(total - tax) net, sum(tax) tax, sum(total) gross from l group by 1, tax_rate order by 1, tax_rate`),
    }],
    summary: ([t]) => [
      { label: "Tax collected", value: sum(t.rows, "tax"), kind: "money" },
      { label: "Sales before tax", value: sum(t.rows, "net"), kind: "money" },
      { label: "Sales with tax", value: sum(t.rows, "gross"), kind: "money" },
      { label: "Effective rate", value: ratio(sum(t.rows, "tax"), sum(t.rows, "net")), kind: "pct", hint: "Tax out of sales before tax" },
    ],
  },
  // 1.77: the Z report of each closed drawer (1.52), and takings per day.
  "day-end": {
    label: "Day end", about: "The money that came in each day, and whether each closed drawer balanced.", perm: "reports:sales", feature: "pos", staff: false,
    run: async (c) => {
      const hasDrawer = c.hasFeature("cash_drawer");
      const [days, drawers] = await Promise.all([
        query(c, `select (created_at at time zone $4)::date::text as day, ${byMethod("amount")}, sum(amount) total
                    from payments where tenant_id = $1 and ${IN_PERIOD("created_at")} group by 1 order by 1`),
        hasDrawer ? query(c, `select to_char(s.closed_at at time zone $4, 'YYYY-MM-DD HH24:MI') closed, s.opening_float, t.*,
                         coalesce((select sum(amount) from cash_movements m where m.session_id = s.id), 0) moved,
                         s.expected, s.counted, s.counted - s.expected variance
                    from cash_sessions s cross join lateral (
                           select ${byMethod("p.amount")} from payments p
                            where p.tenant_id = s.tenant_id and p.created_at >= s.opened_at and p.created_at < s.closed_at) t
                   where s.tenant_id = $1 and ${IN_PERIOD("s.closed_at")} order by s.closed_at`) : Promise.resolve([]),
      ]);
      return [
        { title: "Takings by day", note: "Payments less refunds, by method.", total: true, trend: "total", wide: true,
          cols: [{ key: "day", label: "Day", kind: "date" }, ...methodCols, { key: "total", label: "Total", kind: "money" }], rows: days },
        ...(hasDrawer ? [{ title: "Closed drawers", note: "Variance: counted cash less what should have been in the drawer.", total: true, wide: true,
          cols: [{ key: "closed", label: "Closed" }, { key: "opening_float", label: "Float", kind: "money" as const }, ...methodCols,
                 { key: "moved", label: "Cash in/out", kind: "money" as const }, { key: "expected", label: "Expected", kind: "money" as const },
                 { key: "counted", label: "Counted", kind: "money" as const }, { key: "variance", label: "Variance", kind: "money" as const }],
          rows: drawers }] : []),
      ];
    },
    summary: ([days, drawers]) => [
      { label: "Takings", value: sum(days.rows, "total"), kind: "money", hint: "Payments less refunds" },
      { label: "Cash", value: sum(days.rows, "cash"), kind: "money" },
      ...(drawers ? [
        { label: "Drawers closed", value: drawers.rows.length, kind: "count" as const },
        { label: "Cash variance", value: drawers.rows.length ? sum(drawers.rows, "variance") : null, kind: "money" as const, hint: "Counted less expected; 0 is balanced" },
      ] : []),
    ],
  },
};

/** The tab asked for if this login may see it, else the first one it may. */
export function pickReport(tab: unknown, can: (p: Permission) => boolean, hasFeature: (f: Feature) => boolean) {
  const keys = Object.keys(REPORTS).filter((k) => can(REPORTS[k].perm) && (!REPORTS[k].feature || hasFeature(REPORTS[k].feature!)));
  return typeof tab === "string" && keys.includes(tab) ? tab : keys[0];
}

/**
 * One report as the page, the CSV export and the print view all load it: this login's tab, the period filter (no staff
 * filter on reports without one), the sections, the headline figures and the staff list for the filter.
 */
export async function loadReport(sp: Record<string, string | string[] | undefined>) {
  const ctx = await requireFeaturePermission("reports", "reports:view", "reports:sales");
  const { user, tenant, can, hasFeature } = ctx;
  const tab = pickReport(sp.tab, can, hasFeature);
  if (!tab) forbidden();
  const report = REPORTS[tab];
  const f = reportFilter(sp, tenant.timezone);
  if (!report.staff) f.staff = null;
  const { sections, staff } = await withUser(user.id, async (db) => ({
    sections: await report.run({ db, tenantId: tenant.id, timezone: tenant.timezone, f, can, hasFeature }),
    staff: report.staff ? (await db.query("select id, name from staff where tenant_id = $1 order by sort_order, name", [tenant.id])).rows as { id: string; name: string }[] : [],
  }));
  return { ...ctx, tab, report, f, sections, kpis: report.summary(sections), staff, staffName: staff.find((s) => s.id === f.staff)?.name };
}

export const TOTALLED = new Set(["money", "hours", "count"]);
export const NUMERIC = new Set(["money", "pct", "hours", "count"]);
export const utc = (d: string, o: Intl.DateTimeFormatOptions) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en", { ...o, timeZone: "UTC" });
export const monthName = (ym: string) => utc(`${ym}-01`, { month: "long", year: "numeric" });

/** How cells, headers, totals and headline figures read, on screen and on paper alike. */
export function formatters(currency: string) {
  // Money columns name the currency in their header; cells are plain amounts with the currency's decimals.
  const digits = new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits;
  const amount = new Intl.NumberFormat("en", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const show = (col: Col, v: unknown) => {
    if (v == null) return "-";
    if (col.kind === "money") return amount.format(Number(v));
    if (col.kind === "pct") return `${(Number(v) * 100).toFixed(1)}%`;
    if (col.kind === "hours") return `${Number(v).toFixed(1)} h`;
    if (col.kind === "date") return formatDay(String(v));
    if (col.kind === "month") return monthName(String(v));
    return String(v);
  };
  return {
    show,
    head: (col: Col) => (col.kind === "money" ? `${col.label} (${currency})` : col.label),
    /** The total row's cell for a column: "Total" first, sums under money, hours and counts, blank elsewhere. */
    total: (s: Section, col: Col, i: number) =>
      i === 0 ? "Total" : !col.noTotal && TOTALLED.has(col.kind ?? "") ? show(col, s.rows.reduce((a, r) => a + Number(r[col.key] ?? 0), 0)) : "",
    figure: (k: Kpi) => {
      if (k.value == null) return "-";
      if (typeof k.value === "string") return k.value;
      if (k.kind === "money") return formatPrice(k.value, currency);
      if (k.kind === "pct") return `${(k.value * 100).toFixed(k.value > 0 && k.value < 0.1 ? 1 : 0)}%`;
      return Number.isInteger(k.value) ? k.value.toLocaleString("en") : k.value.toFixed(1);
    },
  };
}
