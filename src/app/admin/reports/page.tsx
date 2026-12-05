import Link from "next/link";
import { ColumnChart } from "@/components/column-chart";
import { PageHeader, Panel } from "@/components/page-header";
import { getPlatformSettings, money } from "@/lib/admin";
import { requireAdmin } from "@/lib/auth/server";
import { pool } from "@/lib/db";

const pct = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)}%` : "—");

/** Platform trends: the last 12 months, all salons together. Months are UTC calendar months. */
export default async function ReportsPage() {
  await requireAdmin();
  const cur = (await getPlatformSettings()).billing_currency;
  const [{ rows: months }, { rows: top }, { rows: [mix] }] = await Promise.all([
    pool.query(
      `select to_char(m, 'Mon YYYY') label,
              (select count(*)::int from bookings b where b.created_at >= m and b.created_at < m + interval '1 month') bookings,
              (select count(*)::int from tenants t where t.created_at >= m and t.created_at < m + interval '1 month') salons,
              (select coalesce(sum(amount), 0)::float from platform_payments p where p.paid_on >= m and p.paid_on < m + interval '1 month') revenue
         from generate_series(date_trunc('month', now()) - interval '11 months', date_trunc('month', now()), interval '1 month') m
        order by m`),
    pool.query(
      `select t.id, t.name, count(b.*)::int n from tenants t
         join bookings b on b.tenant_id = t.id and b.start_at >= now() - interval '30 days' and b.start_at < now()
        group by t.id order by n desc, t.name limit 8`),
    pool.query(
      `select count(*)::int total,
              count(*) filter (where b.status = 'completed')::int completed,
              count(*) filter (where b.status = 'no_show')::int no_show,
              count(*) filter (where b.status = 'cancelled')::int cancelled,
              count(*) filter (where a.source = 'online')::int online
         from bookings b join appointments a on a.id = b.appointment_id
        where b.start_at >= now() - interval '30 days' and b.start_at < now()`),
  ]);
  const series = (key: "bookings" | "salons" | "revenue") =>
    months.map((m) => ({ label: m.label, value: Number(m[key]), display: key === "revenue" ? money(m[key], cur) : String(m[key]) }));
  const topMax = top[0]?.n ?? 0;
  const tiles = [
    { label: "Appointments, last 30 days", value: mix.total },
    { label: "Booked online", value: pct(mix.online, mix.total) },
    { label: "Completed", value: pct(mix.completed, mix.total) },
    { label: "No-shows", value: pct(mix.no_show, mix.total) },
    { label: "Cancelled", value: pct(mix.cancelled, mix.total) },
  ];

  return (
    <div className="grid gap-4">
      <Panel>
        <PageHeader title="Reports" description="All salons together. Charts cover the last 12 months; hover or focus a column for its value." />
      </Panel>

      <dl className="grid gap-4 sm:grid-cols-3 xl:grid-cols-5">
        {tiles.map((t) => (
          <div key={t.label} className="rounded-2xl bg-card p-5 shadow-panel">
            <dt className="text-sm text-muted-foreground">{t.label}</dt>
            <dd className="pt-3 font-heading text-[2rem] leading-none font-medium tracking-tight tabular-nums">{t.value}</dd>
          </div>
        ))}
      </dl>

      <div className="grid gap-4 xl:grid-cols-3">
        <Panel className="grid content-start gap-3">
          <h2 className="text-lg font-medium">Bookings made per month</h2>
          <ColumnChart title="Bookings made per month" data={series("bookings")} />
        </Panel>
        <Panel className="grid content-start gap-3">
          <h2 className="text-lg font-medium">New salons per month</h2>
          <ColumnChart title="New salons per month" data={series("salons")} />
        </Panel>
        <Panel className="grid content-start gap-3">
          <h2 className="text-lg font-medium">Payments collected per month</h2>
          <ColumnChart title={`Payments collected per month (${cur})`} data={series("revenue")} />
        </Panel>
      </div>

      <Panel className="grid gap-3">
        <h2 className="text-lg font-medium">Busiest salons, last 30 days</h2>
        {top.length === 0 ? <p className="rounded-2xl bg-muted p-6 text-center text-muted-foreground">No appointments in the last 30 days.</p> : (
          <ol className="grid gap-3">
            {top.map((t, i) => (
              <li key={t.id} className="grid grid-cols-[1.5rem_minmax(8rem,14rem)_1fr_3rem] items-center gap-3 text-sm">
                <span className="text-muted-foreground">{i + 1}</span>
                <Link href={`/admin/tenants/${t.id}`} className="truncate font-medium hover:underline">{t.name}</Link>
                <span className="h-5" title={`${t.name}: ${t.n} appointments`}>
                  <span className="block h-5 rounded-r bg-foreground/20" style={{ width: `${(t.n / topMax) * 100}%` }} />
                </span>
                <span className="text-right font-medium">{t.n}</span>
              </li>
            ))}
          </ol>
        )}
      </Panel>
    </div>
  );
}
