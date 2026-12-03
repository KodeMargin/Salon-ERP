import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { z } from "zod";
import { cn } from "cn";
import { PageHeader, Panel, Segmented } from "@/components/page-header";
import { getPlatformSettings, money, platformToday } from "@/lib/admin";
import { requireAdmin } from "@/lib/auth/server";
import { addDaysIso, addMonths } from "@/lib/billing";
import { pool } from "@/lib/db";
import { formatDate } from "@/lib/format";

const KIND = {
  joined: { label: "Salon joined", tone: "bg-indigo-100 text-indigo-950", dot: "bg-indigo-600" },
  trial: { label: "Trial ends", tone: "bg-orange-100 text-orange-950", dot: "bg-orange-500" },
  renewal: { label: "Renewal due", tone: "bg-red-100 text-red-950", dot: "bg-red-600" },
  payment: { label: "Payment received", tone: "bg-lime-100 text-lime-950", dot: "bg-lime-600" },
} as const;
type Kind = keyof typeof KIND;
type Event = { day: string; kind: Kind; tenant_id: string; name: string; amount: string | null };

const VIEWS = ["day", "week", "month"] as const;
type View = (typeof VIEWS)[number];
const fmt = (d: string, o: Intl.DateTimeFormatOptions) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en", { ...o, timeZone: "UTC" });
const monday = (d: string) => addDaysIso(d, -((new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7));

/** Platform dates: who joined, whose trial ends, whose paid period runs out, and money received. UTC days. */
export default async function PlatformCalendarPage({ searchParams }: PageProps<"/admin/calendar">) {
  await requireAdmin();
  const cur = (await getPlatformSettings()).billing_currency;
  const sp = await searchParams;
  const today = platformToday();
  const view: View = VIEWS.find((v) => v === sp.view) ?? "month";
  const date = z.iso.date().safeParse(sp.date).data ?? today;

  // Days shown: the month padded to whole weeks, one week, or one day.
  const first = `${date.slice(0, 7)}-01`;
  const gridStart = view === "month" ? monday(first) : view === "week" ? monday(date) : date;
  const days = view === "day" ? 1 : view === "week" ? 7
    : Math.ceil((Date.parse(`${addMonths(first, 1)}T00:00:00Z`) - Date.parse(`${gridStart}T00:00:00Z`)) / 86_400_000 / 7) * 7;
  const gridEnd = addDaysIso(gridStart, days);
  const horizon = addDaysIso(today, 30);

  const { rows: events } = await pool.query<Event>(
    `select * from (
       select created_at::date::text as day, 'joined' kind, id tenant_id, name, null::text amount from tenants
       union all select trial_ends_on::text, 'trial', id, name, null from tenants where subscription_status = 'trial' and trial_ends_on is not null
       union all select paid_until::text, 'renewal', id, name, monthly_fee::text from tenants where subscription_status = 'active' and paid_until is not null
       union all select p.paid_on::text, 'payment', t.id, t.name, p.amount::text from platform_payments p join tenants t on t.id = p.tenant_id
     ) e where (day >= $1 and day < $2) or (day >= $3 and day <= $4)
     order by day, kind, name`,
    [gridStart, gridEnd, today, horizon],
  );
  const on = (d: string) => events.filter((e) => e.day === d);
  const upcoming = events.filter((e) => e.day >= today && e.day <= horizon && (e.kind === "trial" || e.kind === "renewal"));

  const href = (p: { view?: View; date?: string }) => `/admin/calendar?${new URLSearchParams({ view, date, ...p })}`;
  const step = (n: number) => view === "month" ? addMonths(first, n) : addDaysIso(date, n * (view === "week" ? 7 : 1));
  const label = view === "month" ? fmt(date, { month: "long", year: "numeric" })
    : view === "week" ? `${fmt(gridStart, { day: "numeric", month: "short" })} – ${fmt(addDaysIso(gridStart, 6), { day: "numeric", month: "short", year: "numeric" })}`
    : fmt(date, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const nav = "grid size-9 place-items-center rounded-full hover:bg-muted";
  const entry = (e: Event, j: number, big = false) => (
    <Link key={j} href={`/admin/tenants/${e.tenant_id}`} title={`${KIND[e.kind].label}: ${e.name}`}
      className={cn("truncate rounded-md px-1.5 py-0.5 text-[11px] leading-4 hover:opacity-80", big && "py-1 text-xs", KIND[e.kind].tone)}>
      {e.kind === "payment" && e.amount ? `${money(e.amount, cur)} · ` : ""}{e.name}
    </Link>
  );

  return (
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
      <Panel className="grid min-w-0 gap-4">
        <PageHeader title="Calendar" description="Platform dates in UTC. Click an entry to open the salon." />
        <div className="flex flex-wrap items-center gap-3">
          <div className="mr-auto flex items-center gap-1">
            <p className="mr-2 font-semibold">{label}</p>
            <Link href={href({ date: step(-1) })} className={nav} aria-label="Previous"><ChevronLeft className="size-4" /></Link>
            <Link href={href({ date: step(1) })} className={nav} aria-label="Next"><ChevronRight className="size-4" /></Link>
            {(today < gridStart || today >= gridEnd) && <Link href={href({ date: today })} className="ml-1 text-sm text-muted-foreground hover:underline">Today</Link>}
          </div>
          <Segmented label="View" options={VIEWS.map((v) => ({ href: href({ view: v }), label: { day: "Daily", week: "Weekly", month: "Monthly" }[v], active: v === view }))} />
          <ul className="flex flex-wrap gap-3 text-xs" aria-label="Legend">
            {(Object.keys(KIND) as Kind[]).map((k) => (
              <li key={k} className="flex items-center gap-1.5"><span className={cn("size-2.5 rounded-full", KIND[k].dot)} />{KIND[k].label}</li>
            ))}
          </ul>
        </div>

        {view === "day" ? (
          on(date).length === 0 ? <p className="rounded-2xl bg-muted p-6 text-center text-sm text-muted-foreground">Nothing on this day.</p> : (
            <ul className="grid gap-2">
              {on(date).map((e, i) => (
                <li key={i}>
                  <Link href={`/admin/tenants/${e.tenant_id}`} className={cn("flex items-center gap-3 rounded-2xl p-4 text-sm hover:opacity-80", KIND[e.kind].tone)}>
                    <span className={cn("size-2.5 shrink-0 rounded-full", KIND[e.kind].dot)} />
                    <span className="font-medium">{e.name}</span>
                    <span className="ml-auto">{KIND[e.kind].label}{e.amount ? ` · ${money(e.amount, cur)}` : ""}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )
        ) : (
          <div className="overflow-x-auto rounded-2xl border">
            <div className="grid min-w-[44rem] grid-cols-7">
              {Array.from({ length: 7 }, (_, i) => (
                <div key={i} className="border-b py-2 text-center text-xs font-medium text-muted-foreground">{fmt(addDaysIso(gridStart, i), { weekday: "short" })}</div>
              ))}
              {Array.from({ length: days }, (_, i) => {
                const d = addDaysIso(gridStart, i);
                const list = on(d);
                const max = view === "week" ? list.length : 3; // the week view has room for everything
                return (
                  <div key={d} className={cn("grid content-start gap-1 border-b border-l p-1.5 [&:nth-child(7n+1)]:border-l-0",
                    view === "week" ? "min-h-80" : "min-h-28", view === "month" && !d.startsWith(date.slice(0, 7)) && "bg-muted/40")}>
                    <Link href={href({ view: "day", date: d })} aria-label={fmt(d, { weekday: "long", day: "numeric", month: "long" })}
                      className={cn("grid size-6 place-items-center rounded-full text-xs hover:ring-2 hover:ring-primary/30",
                        d === today ? "bg-primary font-semibold text-primary-foreground" : view === "month" && !d.startsWith(date.slice(0, 7)) && "text-muted-foreground")}>
                      {Number(d.slice(8))}
                    </Link>
                    {list.slice(0, max).map((e, j) => entry(e, j, view === "week"))}
                    {list.length > max && <Link href={href({ view: "day", date: d })} className="px-1.5 text-[11px] text-muted-foreground hover:underline">+{list.length - max} more</Link>}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </Panel>

      <Panel className="grid content-start gap-3">
        <h2 className="text-lg font-semibold text-primary">Next 30 days</h2>
        <p className="text-sm text-muted-foreground">Trials ending and renewals due: the salons to contact.</p>
        {upcoming.length === 0 ? <p className="rounded-2xl bg-muted p-4 text-center text-sm text-muted-foreground">Nothing due.</p> : (
          <ul className="grid gap-2">
            {upcoming.map((e, i) => (
              <li key={i}>
                <Link href={`/admin/tenants/${e.tenant_id}`} className="flex items-center gap-3 rounded-2xl bg-muted/60 p-3 text-sm hover:bg-muted">
                  <span className={cn("size-2.5 shrink-0 rounded-full", KIND[e.kind].dot)} />
                  <span className="grid min-w-0">
                    <span className="truncate font-medium">{e.name}</span>
                    <span className="text-xs text-muted-foreground">{KIND[e.kind].label} · {formatDate(e.day)}{e.kind === "renewal" && e.amount ? ` · ${money(e.amount, cur)}` : ""}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
