import Link from "next/link";
import { PageHeader, Panel } from "@/components/page-header";
import { buttonVariants } from "@/components/ui/button";
import { getTenantContext } from "@/lib/auth/server";
import { addDays, localDate } from "@/lib/availability";
import { withUser } from "@/lib/db";
import { formatDate, formatPrice, formatTime } from "@/lib/format";
import { STATUS_CARD, StatusPill } from "./bookings/status";
import { Checklist } from "./checklist";
import { MiniCalendar, UpNextToday } from "./rail";
import { LINES, OCCUPANCY, VISITS } from "./reports/data";

/** FR-50-52. RLS scopes the list: bookings:view sees the salon, my-bookings:view their own. Totals need reports:view, sales reports:sales. */
export default async function Dashboard() {
  const ctx = await getTenantContext();
  const { user, tenant, can, hasFeature } = ctx;
  const all = can("bookings:view");
  const bookingsOn = hasFeature("bookings");
  const posOn = hasFeature("pos");
  const inventoryOn = hasFeature("inventory");
  const reportsOn = hasFeature("reports");
  const today = localDate(new Date(), tenant.timezone);
  const monday = addDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7));
  const range = (from: string, to: string) => [tenant.id, from, to, tenant.timezone];
  const inRange = "b.tenant_id = $1 and b.start_at >= $2::timestamp at time zone $4 and b.start_at < $3::timestamp at time zone $4";

  // 1.70: the reports' own queries, for this week (reports/data.ts takes the last day included).
  const thisWeek = [tenant.id, monday, addDays(monday, 6), tenant.timezone, null];
  const figures = can("reports:view") && reportsOn;

  const { todays, week, top, low, occ, fresh, sold } = await withUser(user.id, async (c) => {
    const [{ rows: todays }, { rows: [week] }, { rows: top }, { rows: [low] }, { rows: [occ] }, { rows: [fresh] }, { rows: [sold] }] = await Promise.all([
      bookingsOn ? c.query(
        `select b.id, b.start_at, b.end_at, b.status, b.price, v.price_from, c.name customer, v.name service, s.name staff
           from bookings b join customers c on c.tenant_id = b.tenant_id and c.id = b.customer_id
           join services v on v.tenant_id = b.tenant_id and v.id = b.service_id
           join staff s on s.tenant_id = b.tenant_id and s.id = b.staff_id
          where ${inRange} and b.status <> 'cancelled' order by b.start_at`,
        range(today, addDays(today, 1))) : { rows: [] },
      bookingsOn ? c.query(
        `select count(*) filter (where status <> 'cancelled') bookings, count(*) filter (where status = 'no_show') no_shows
           from bookings b where ${inRange}`,
        range(monday, addDays(monday, 7))) : { rows: [{ bookings: 0, no_shows: 0 }] },
      bookingsOn && figures ? c.query(
        `select v.name, count(*) n from bookings b join services v on v.tenant_id = b.tenant_id and v.id = b.service_id
          where ${inRange} and b.status not in ('cancelled', 'no_show') group by v.name order by n desc, v.name limit 5`,
        range(addDays(today, -30), addDays(today, 1))) : { rows: [] },
      // 1.63: RLS counts none without inventory:manage. The notifications centre (1.83) also says when each one runs low.
      inventoryOn ? c.query("select count(*)::int n from products where tenant_id = $1 and is_active and retail_stock + pro_stock <= reorder_level", [tenant.id]) : { rows: [{ n: 0 }] },
      ...(figures && bookingsOn ? [
        c.query(`select coalesce(sum(booked), 0)::float8 booked, coalesce(sum(available), 0)::float8 available from (${OCCUPANCY}) o`, thisWeek),
        c.query(`with ${VISITS} select count(*) filter (where is_new)::int n from p`, thisWeek),
      ] : [{ rows: [] }, { rows: [] }]),
      can("reports:sales") && reportsOn && posOn ? c.query(`with l as (${LINES}) select coalesce(sum(total - tax), 0) net from l`, thisWeek) : { rows: [] },
    ]);
    return { todays, week, top, low, occ, fresh, sold };
  });

  const calendarHref = (p: Record<string, string>) => `/app/calendar?${new URLSearchParams(p)}`;
  const tiles = [
    ...(sold ? [{ label: "Sales this week, before tax", value: formatPrice(sold.net, tenant.currency), key: true }] : []),
    ...(bookingsOn ? [
      { label: "Bookings this week", value: week.bookings },
      { label: "Occupancy this week", value: occ?.available ? `${Math.round((occ.booked / occ.available) * 100)}%` : "-" },
      { label: "New clients this week", value: fresh?.n ?? 0 },
      { label: "No-shows this week", value: week.no_shows },
    ] : []),
  ];

  return (
    // xl: as on the calendar, each column scrolls on its own (p-2/-m-2: room for the panels' shadows inside the scroller).
    <div className="grid items-start gap-4 xl:h-[calc(100dvh-6rem)] xl:grid-cols-[minmax(0,1fr)_340px] xl:grid-rows-[minmax(0,1fr)] xl:*:relative xl:*:-m-2 xl:*:max-h-[calc(100%+1rem)] xl:*:overflow-y-auto xl:*:p-2">
      <div className="grid min-w-0 gap-4">
        {can("settings:update") && <Checklist ctx={ctx} />}
        {low.n > 0 && (
          <Link href="/app/inventory?show=low" className="rounded-xl bg-amber-100 px-4 py-3 text-sm text-amber-950 hover:underline">
            {low.n === 1 ? "1 product is" : `${low.n} products are`} low on stock.
          </Link>
        )}
        {figures && tiles.length > 0 && (
          <dl className="grid grid-cols-2 gap-4 lg:grid-cols-3 2xl:grid-cols-5">
            {tiles.map((t) => (
              <div key={t.label} className={`rounded-2xl p-5 ${t.key ? "surface-brand" : "bg-card shadow-panel"}`}>
                <dt className={`text-sm ${t.key ? "text-primary-foreground/75" : "text-muted-foreground"}`}>{t.label}</dt>
                <dd className="pt-3 font-heading text-[2rem] leading-none font-medium tracking-tight tabular-nums">{t.value}</dd>
              </div>
            ))}
          </dl>
        )}

        {bookingsOn && (
        <Panel className="grid gap-4">
          <PageHeader title="Today's schedule" description={formatDate(today)}>
            {bookingsOn && (all || can("my-bookings:view")) && (
              <Link href="/app/calendar" className={buttonVariants({ variant: "outline" })}>Open calendar</Link>
            )}
          </PageHeader>
          {todays.length === 0 ? (
            <div className="grid justify-items-center gap-3 rounded-xl bg-muted p-6 text-center text-sm text-muted-foreground">
              <p>No bookings today</p>
              {can("bookings:create") && (
                <Link href="/app/bookings/new" className={buttonVariants({ size: "sm" })}>New booking</Link>
              )}
            </div>
          ) : (
            <ul className="grid gap-2">
              {todays.map((b) => (
                <li key={b.id} className="grid grid-cols-[4.5rem_1fr] items-stretch gap-3">
                  <span className="pt-3 text-right text-xs text-muted-foreground tabular-nums">{formatTime(b.start_at, tenant.timezone)}</span>
                  <Link href={`/app/bookings/${b.id}`} scroll={false}
                    className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border p-3 transition-colors ${STATUS_CARD[b.status]}`}>
                    <span className="grid min-w-0">
                      <span className="truncate text-sm font-medium">{b.customer}</span>
                      <span className="truncate text-xs text-muted-foreground tabular-nums">
                        {formatTime(b.start_at, tenant.timezone)}-{formatTime(b.end_at, tenant.timezone)} · {b.service}{all && ` · ${b.staff}`}
                      </span>
                    </span>
                    <span className="ml-auto flex items-center gap-3">
                      <StatusPill status={b.status} />
                      <span className="text-sm tabular-nums">{formatPrice(b.price, tenant.currency, b.price_from)}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        )}

        {figures && bookingsOn && (
          <Panel className="grid gap-3">
            <PageHeader title="Top services" description="Last 30 days" />
            {top.length === 0 ? <p className="text-sm text-muted-foreground">No bookings in the last 30 days</p> : (
              <ol className="grid gap-2">
                {top.map((s, i) => (
                  <li key={s.name} className="grid gap-1.5">
                    <span className="flex text-sm"><span className="w-5 text-muted-foreground tabular-nums">{i + 1}</span>{s.name}<span className="ml-auto tabular-nums">{s.n}</span></span>
                    <span className="ml-5 h-1.5 rounded-full bg-muted">
                      <span className={`block h-1.5 rounded-full ${i === 0 ? "bg-brand" : "bg-foreground/20"}`} style={{ width: `${(s.n / top[0].n) * 100}%` }} />
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </Panel>
        )}
      </div>

      {bookingsOn && (all || can("my-bookings:view")) && (
        <aside className="grid gap-4">
          <MiniCalendar date={today} today={today} hrefFor={(d) => calendarHref({ date: d })} />
          <UpNextToday ctx={ctx} />
        </aside>
      )}
    </div>
  );
}
