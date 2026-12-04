import Link from "next/link";
import { PageHeader, Panel } from "@/components/page-header";
import { buttonVariants } from "@/components/ui/button";
import { getTenantContext } from "@/lib/auth/server";
import { addDays, localDate } from "@/lib/availability";
import { withUser } from "@/lib/db";
import { formatDate, formatPrice, formatTime } from "@/lib/format";
import { STATUS_CARD, StatusPill } from "./bookings/status";
import { MiniCalendar, NewBookings } from "./rail";

/** FR-50–52. RLS scopes the list: bookings:view sees the salon, my-bookings:view their own. Totals need reports:view. */
export default async function Dashboard() {
  const ctx = await getTenantContext();
  const { user, tenant, can } = ctx;
  const all = can("bookings:view");
  const today = localDate(new Date(), tenant.timezone);
  const monday = addDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7));
  const range = (from: string, to: string) => [tenant.id, from, to, tenant.timezone];
  const inRange = "b.tenant_id = $1 and b.start_at >= $2::timestamp at time zone $4 and b.start_at < $3::timestamp at time zone $4";

  const { todays, week, top } = await withUser(user.id, async (c) => {
    const [{ rows: todays }, { rows: [week] }, { rows: top }] = await Promise.all([
      c.query(
        `select b.id, b.start_at, b.end_at, b.status, b.price, v.price_from, c.name customer, v.name service, s.name staff
           from bookings b join customers c on c.tenant_id = b.tenant_id and c.id = b.customer_id
           join services v on v.tenant_id = b.tenant_id and v.id = b.service_id
           join staff s on s.tenant_id = b.tenant_id and s.id = b.staff_id
          where ${inRange} and b.status <> 'cancelled' order by b.start_at`,
        range(today, addDays(today, 1))),
      c.query(
        `select count(*) filter (where status <> 'cancelled') bookings,
                coalesce(sum(price) filter (where status = 'completed'), 0) revenue,
                count(*) filter (where status = 'no_show') no_shows
           from bookings b where ${inRange}`,
        range(monday, addDays(monday, 7))),
      c.query(
        `select v.name, count(*) n from bookings b join services v on v.tenant_id = b.tenant_id and v.id = b.service_id
          where ${inRange} and b.status not in ('cancelled', 'no_show') group by v.name order by n desc, v.name limit 5`,
        range(addDays(today, -30), addDays(today, 1))),
    ]);
    return { todays, week, top };
  });

  const calendarHref = (p: Record<string, string>) => `/app/calendar?${new URLSearchParams(p)}`;
  const tiles = [
    { label: "Bookings this week", value: week.bookings, tone: "bg-indigo-50 text-indigo-950" },
    { label: "Revenue (completed)", value: formatPrice(week.revenue, tenant.currency), tone: "bg-lime-50 text-lime-950" },
    { label: "No-shows", value: week.no_shows, tone: "bg-orange-50 text-orange-950" },
  ];

  return (
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="grid min-w-0 gap-4">
        {can("reports:view") && (
          <dl className="grid gap-4 sm:grid-cols-3">
            {tiles.map((t) => (
              <div key={t.label} className={`rounded-3xl p-5 ${t.tone}`}>
                <dt className="text-sm opacity-70">{t.label}</dt>
                <dd className="pt-1 text-3xl font-semibold">{t.value}</dd>
              </div>
            ))}
          </dl>
        )}

        <Panel className="grid gap-4">
          <PageHeader title="Today's schedule" description={formatDate(today)}>
            {(all || can("my-bookings:view")) && (
              <Link href="/app/calendar" className={buttonVariants({ variant: "outline" })}>Open calendar</Link>
            )}
          </PageHeader>
          {todays.length === 0 ? <p className="rounded-2xl bg-muted p-6 text-center text-muted-foreground">No bookings today.</p> : (
            <ul className="grid gap-2">
              {todays.map((b) => (
                <li key={b.id} className="grid grid-cols-[4.5rem_1fr] items-stretch gap-3">
                  <span className="pt-3 text-right text-xs font-medium text-muted-foreground">{formatTime(b.start_at, tenant.timezone)}</span>
                  <Link href={calendarHref({ date: today, booking: b.id })}
                    className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl border p-3 transition-colors ${STATUS_CARD[b.status]}`}>
                    <span className="grid min-w-0">
                      <span className="truncate text-sm font-semibold">{b.customer}</span>
                      <span className="truncate text-xs text-foreground/60">
                        {formatTime(b.start_at, tenant.timezone)}–{formatTime(b.end_at, tenant.timezone)} · {b.service}{all && ` · ${b.staff}`}
                      </span>
                    </span>
                    <span className="ml-auto flex items-center gap-3">
                      <StatusPill status={b.status} />
                      <span className="text-sm font-semibold">{formatPrice(b.price, tenant.currency, b.price_from)}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        {can("reports:view") && (
          <Panel className="grid gap-3">
            <PageHeader title="Top services" description="Last 30 days" />
            {top.length === 0 ? <p className="text-muted-foreground">No bookings yet.</p> : (
              <ol className="grid gap-2">
                {top.map((s, i) => (
                  <li key={s.name} className="grid gap-1">
                    <span className="flex text-sm"><span className="mr-2 text-muted-foreground">{i + 1}.</span>{s.name}<span className="ml-auto font-medium">{s.n}</span></span>
                    <span className="h-2 rounded-full bg-muted">
                      <span className="block h-2 rounded-full bg-linear-to-r from-[#3b7bff] to-[#1d4ed8]" style={{ width: `${(s.n / top[0].n) * 100}%` }} />
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </Panel>
        )}
      </div>

      {(all || can("my-bookings:view")) && (
        <aside className="grid gap-4">
          <MiniCalendar date={today} today={today} hrefFor={(d) => calendarHref({ date: d })} />
          <NewBookings ctx={ctx} hrefFor={(id) => calendarHref({ date: today, booking: id })} />
        </aside>
      )}
    </div>
  );
}
