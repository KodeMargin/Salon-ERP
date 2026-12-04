import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import Link from "next/link";
import { z } from "zod";
import { cn } from "cn";
import { PageHeader, Panel, Segmented } from "@/components/page-header";
import { buttonVariants } from "@/components/ui/button";
import { requirePermission } from "@/lib/auth/server";
import { addDays, localDate } from "@/lib/availability";
import { withUser } from "@/lib/db";
import { formatPrice } from "@/lib/format";
import { BookingPanel } from "../bookings/panel";
import { STATUS_CARD, StatusPill } from "../bookings/status";
import { MiniCalendar, NewBookings } from "../rail";

const PPM = 1.6; // pixels per minute
const mins = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const hourLabel = (h: number) => `${String(h % 12 || 12).padStart(2, "0")}:00 ${h < 12 ? "AM" : "PM"}`;
type Row = {
  id: string; staff_id: string; staff: string; status: string; d: string; s: string; e: string; len: number;
  customer: string; service: string; price: string; price_from: boolean;
};

/** FR-37: week view (a column per day) and day view (a column per staff member), in the salon's time zone. Without bookings:view, only your own. */
export default async function CalendarPage({ searchParams }: PageProps<"/app/calendar">) {
  const ctx = await requirePermission("bookings:view", "my-bookings:view");
  const { user, tenant, can, staffId } = ctx;
  const all = can("bookings:view");
  const sp = await searchParams;
  const today = localDate(new Date(), tenant.timezone);
  const view = sp.view === "day" ? "day" : "week";
  const date = z.iso.date().safeParse(sp.date).data ?? today;
  const bookingId = z.uuid().safeParse(sp.booking).data;
  const from = view === "week" ? addDays(date, -((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7)) : date; // weeks start Monday
  const days = view === "week" ? Array.from({ length: 7 }, (_, i) => addDays(from, i)) : [date];

  const { bookings, staff, hours } = await withUser(user.id, async (c) => {
    // RLS already limits staff to their own bookings.
    const { rows: bookings } = await c.query<Row>(
      `select b.id, b.staff_id, s.name staff, b.status, to_char(b.start_at at time zone $4, 'YYYY-MM-DD') d,
              to_char(b.start_at at time zone $4, 'HH24:MI') s, to_char(b.end_at at time zone $4, 'HH24:MI') e,
              extract(epoch from b.end_at - b.start_at)::int / 60 len, c.name customer, v.name service, b.price, v.price_from
         from bookings b join customers c on c.tenant_id = b.tenant_id and c.id = b.customer_id
         join services v on v.tenant_id = b.tenant_id and v.id = b.service_id
         join staff s on s.tenant_id = b.tenant_id and s.id = b.staff_id
        where b.tenant_id = $1 and b.status <> 'cancelled'
          and b.start_at >= $2::timestamp at time zone $4 and b.start_at < $3::timestamp at time zone $4
        order by b.start_at`,
      [tenant.id, from, addDays(from, days.length), tenant.timezone],
    );
    const [{ rows: staff }, { rows: [hours] }] = await Promise.all([
      c.query<{ id: string; name: string }>(
        "select id, name from staff where tenant_id = $1 and (is_active or id = any($2)) order by sort_order, name",
        [tenant.id, bookings.map((b) => b.staff_id)]),
      // Day view: that weekday's hours. Week view: the widest span of the week.
      c.query(
        `select to_char(min(open_time), 'HH24:MI') open, to_char(max(close_time), 'HH24:MI') close
           from business_hours where tenant_id = $1 and ($2::int is null or weekday = $2)`,
        [tenant.id, view === "day" ? new Date(`${date}T00:00:00Z`).getUTCDay() : null]),
    ]);
    return { bookings, staff: all ? staff : staff.filter((s) => s.id === staffId), hours };
  });

  const href = (p: Record<string, string | undefined>) =>
    `/app/calendar?${new URLSearchParams(Object.entries({ view, date, ...p }).filter((e): e is [string, string] => !!e[1]))}`;
  const step = view === "week" ? 7 : 1;

  // Axis: opening hours, stretched to fit any booking outside them, whole hours.
  const top = Math.floor(Math.min(mins(hours?.open ?? "09:00"), ...bookings.map((b) => mins(b.s))) / 60) * 60;
  const bottom = Math.ceil(Math.max(mins(hours?.close ?? "18:00"), ...bookings.map((b) => mins(b.s) + b.len)) / 60) * 60;
  const height = (bottom - top) * PPM;
  const now = new Intl.DateTimeFormat("en-GB", { timeZone: tenant.timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());
  const nowTop = mins(now) >= top && mins(now) <= bottom ? (mins(now) - top) * PPM : null;

  // Week: a column per day. Day: a column per staff member.
  const columns = view === "week"
    ? days.map((d) => ({ key: d, today: d === today, rows: bookings.filter((b) => b.d === d), head: (
        <Link href={href({ view: "day", date: d })} className="grid justify-items-center gap-0.5 py-3">
          <span className={cn("text-lg font-semibold", d === today && "text-primary")}>{Number(d.slice(8))}</span>
          <span className={cn("text-xs text-muted-foreground", d === today && "text-primary")}>
            {new Date(`${d}T00:00:00Z`).toLocaleDateString("en", { weekday: "short", timeZone: "UTC" })}
          </span>
        </Link>
      ) }))
    : staff.map((s) => ({ key: s.id, today: date === today, rows: bookings.filter((b) => b.staff_id === s.id), head: (
        <p className="truncate py-4 text-center text-sm font-semibold">{s.name}</p>
      ) }));
  const monthLabel = new Date(`${date}T00:00:00Z`).toLocaleDateString("en", { month: "long", year: "numeric", timeZone: "UTC" });

  return (
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
      <Panel className="grid min-w-0 gap-4">
        <PageHeader title="Booking calendar">
          <Segmented label="Mode" options={[
            { href: "/app/bookings", label: "List mode", active: false },
            { href: href({}), label: "Calendar mode", active: true },
          ]} />
        </PageHeader>

        <div className="flex flex-wrap items-center gap-3">
          <div className="mr-auto flex items-center gap-1">
            <p className="mr-2 font-semibold">{view === "week" ? monthLabel : new Date(`${date}T00:00:00Z`).toLocaleDateString("en", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })}</p>
            <Link href={href({ date: addDays(date, -step) })} className="grid size-8 place-items-center rounded-full hover:bg-muted" aria-label="Previous"><ChevronLeft className="size-4" /></Link>
            <Link href={href({ date: addDays(date, step) })} className="grid size-8 place-items-center rounded-full hover:bg-muted" aria-label="Next"><ChevronRight className="size-4" /></Link>
            {date !== today && <Link href={href({ date: today })} className={buttonVariants({ variant: "ghost", size: "sm" })}>Today</Link>}
          </div>
          <Segmented label="View" options={[
            { href: href({ view: "day" }), label: "Daily", active: view === "day" },
            { href: href({ view: "week" }), label: "Weekly", active: view === "week" },
          ]} />
          {can("bookings:create") && (
            <Link href="/app/bookings/new" className={buttonVariants({ className: "bg-foreground text-background hover:bg-foreground/90" })}>Add booking <Plus /></Link>
          )}
        </div>

        {columns.length === 0 ? <p className="text-muted-foreground">No staff yet.</p> : (
          <div className="overflow-x-auto rounded-2xl border">
            <div className="grid min-w-max" style={{ gridTemplateColumns: `5.5rem repeat(${columns.length}, minmax(8.5rem, 1fr))` }}>
              <div className="sticky left-0 z-10 grid place-items-center border-b bg-card text-xs font-medium text-muted-foreground">
                {new Intl.DateTimeFormat("en", { timeZone: tenant.timezone, timeZoneName: "short" }).formatToParts(new Date()).find((p) => p.type === "timeZoneName")?.value}
              </div>
              {columns.map((c) => (
                <div key={c.key} className={cn("border-b border-l", c.today && view === "week" && "border-b-2 border-b-primary")}>{c.head}</div>
              ))}

              <div className="sticky left-0 z-10 bg-card text-xs text-muted-foreground" style={{ height }}>
                {Array.from({ length: (bottom - top) / 60 }, (_, i) => (
                  <span key={i} className={cn("absolute right-3", i === 0 ? "translate-y-1" : "-translate-y-1/2")} style={{ top: i * 60 * PPM }}>{hourLabel(top / 60 + i)}</span>
                ))}
              </div>
              {columns.map((c) => (
                <div key={c.key} className="relative border-l"
                  style={{ height, backgroundImage: `repeating-linear-gradient(to bottom, var(--border) 0 1px, transparent 1px ${60 * PPM}px)` }}>
                  {c.today && nowTop !== null && (
                    <div className="pointer-events-none absolute inset-x-0 z-10 h-0.5 bg-primary" style={{ top: nowTop }} aria-label={`Now, ${now}`}>
                      <span className="absolute -top-1 -left-1 size-2.5 rounded-full bg-primary" />
                    </div>
                  )}
                  {c.rows.map((b) => (
                    <Link key={b.id} href={href({ booking: b.id })} scroll={false}
                      className={cn("absolute inset-x-1 grid content-start gap-1 overflow-hidden rounded-xl border p-2 text-xs leading-tight transition-colors",
                        STATUS_CARD[b.status], b.id === bookingId && "ring-2 ring-primary")}
                      style={{ top: (mins(b.s) - top) * PPM + 1, height: Math.max(b.len * PPM - 2, 22) }}>
                      <span className="font-semibold">{b.customer}</span>
                      <span className="text-foreground/60">{b.s}–{b.e} · {b.service}</span>
                      <StatusPill status={b.status} />
                      <span className="mt-auto flex items-center justify-between gap-1 text-foreground/70">
                        <span className="truncate">{view === "week" && all ? b.staff : ""}</span>
                        <span className="font-medium">{formatPrice(b.price, tenant.currency, b.price_from)}</span>
                      </span>
                    </Link>
                  ))}
                </div>
              ))}
            </div>
          </div>
        )}
        <p className="text-xs text-muted-foreground">Times in {tenant.timezone.replaceAll("_", " ")}.</p>
      </Panel>

      <aside className="grid gap-4">
        <MiniCalendar date={date} today={today} hrefFor={(d) => href({ date: d, booking: undefined })} />
        <NewBookings ctx={ctx} hrefFor={(id) => href({ booking: id })} />
      </aside>

      {bookingId && <BookingPanel id={bookingId} ctx={ctx} closeHref={href({})} />}
    </div>
  );
}
