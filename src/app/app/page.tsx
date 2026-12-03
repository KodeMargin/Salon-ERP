import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { getTenantContext } from "@/lib/auth/server";
import { addDays, localDate } from "@/lib/availability";
import { withUser } from "@/lib/db";
import { formatDate, formatPrice, formatTime } from "@/lib/format";
import { STATUS_LABEL } from "./bookings/panel";

/** FR-50–52. RLS scopes the list: bookings:view sees the salon, my-bookings:view their own. Totals need reports:view. */
export default async function Dashboard() {
  const { user, tenant, can } = await getTenantContext();
  const all = can("bookings:view");
  const today = localDate(new Date(), tenant.timezone);
  const monday = addDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7));
  const range = (from: string, to: string) => [tenant.id, from, to, tenant.timezone];
  const inRange = "b.tenant_id = $1 and b.start_at >= $2::timestamp at time zone $4 and b.start_at < $3::timestamp at time zone $4";

  const { todays, week, top } = await withUser(user.id, async (c) => {
    const [{ rows: todays }, { rows: [week] }, { rows: top }] = await Promise.all([
      c.query(
        `select b.id, b.start_at, b.status, c.name customer, v.name service, s.name staff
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
          where ${inRange} and b.status in ('confirmed', 'completed') group by v.name order by n desc, v.name limit 5`,
        range(addDays(today, -30), addDays(today, 1))),
    ]);
    return { todays, week, top };
  });

  return (
    <div className="mx-auto grid max-w-3xl gap-6">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto font-heading text-3xl">Today · {formatDate(today)}</h1>
        {(all || can("my-bookings:view")) && <Link href="/app/calendar" className={buttonVariants({ variant: "outline" })}>Calendar</Link>}
        {can("bookings:create") && <Link href="/app/bookings/new" className={buttonVariants()}>New booking</Link>}
        {all && <Link href={`/${tenant.slug}`} className={buttonVariants({ variant: "ghost" })}>Booking page ↗</Link>}
      </div>

      <section className="grid gap-2">
        {todays.length === 0 ? <p className="text-muted-foreground">No bookings today.</p> : (
          <ul className="grid gap-1">
            {todays.map((b) => (
              <li key={b.id}>
                <Link href={`/app/calendar?date=${today}&booking=${b.id}`} className="flex flex-wrap items-center gap-2 rounded-lg border p-2 hover:bg-muted">
                  <span className="w-20 font-medium">{formatTime(b.start_at, tenant.timezone)}</span>
                  <span>{b.customer}</span>
                  <span className="text-sm text-muted-foreground">{b.service}{all && ` · ${b.staff}`}</span>
                  {b.status !== "confirmed" && <Badge variant="secondary" className="ml-auto">{STATUS_LABEL[b.status]}</Badge>}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {can("reports:view") && <>
      <section className="grid gap-2">
        <h2 className="font-heading text-xl">This week</h2>
        <dl className="grid grid-cols-3 gap-2 text-center">
          {[["Bookings", week.bookings], ["Revenue (completed)", formatPrice(week.revenue, tenant.currency)], ["No-shows", week.no_shows]].map(([k, v]) => (
            <div key={k} className="rounded-lg border p-3"><dt className="text-sm text-muted-foreground">{k}</dt><dd className="text-2xl font-medium">{v}</dd></div>
          ))}
        </dl>
      </section>

      <section className="grid gap-2">
        <h2 className="font-heading text-xl">Top services, last 30 days</h2>
        {top.length === 0 ? <p className="text-muted-foreground">No bookings yet.</p> : (
          <ol className="grid gap-1">
            {top.map((s, i) => (
              <li key={s.name} className="flex gap-2"><span className="text-muted-foreground">{i + 1}.</span> {s.name} <span className="ml-auto">{s.n}</span></li>
            ))}
          </ol>
        )}
      </section>
      </>}
    </div>
  );
}
