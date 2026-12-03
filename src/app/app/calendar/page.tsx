import Link from "next/link";
import { z } from "zod";
import { buttonVariants } from "@/components/ui/button";
import { requirePermission } from "@/lib/auth/server";
import { addDays, localDate } from "@/lib/availability";
import { withUser } from "@/lib/db";
import { formatDate, formatDay } from "@/lib/format";
import { cn } from "@/lib/utils";
import { BookingPanel } from "../bookings/panel";

const PPM = 1.2; // pixels per minute in the day view
const mins = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
type Row = { id: string; staff_id: string; status: string; d: string; s: string; e: string; len: number; customer: string; service: string };

/** FR-37: day view (a column per staff member) and week view, in the salon's time zone. Without bookings:view, only your own. */
export default async function CalendarPage({ searchParams }: PageProps<"/app/calendar">) {
  const ctx = await requirePermission("bookings:view", "my-bookings:view");
  const { user, tenant, can, staffId } = ctx;
  const all = can("bookings:view");
  const sp = await searchParams;
  const today = localDate(new Date(), tenant.timezone);
  const view = sp.view === "week" ? "week" : "day";
  const date = z.iso.date().safeParse(sp.date).data ?? today;
  const bookingId = z.uuid().safeParse(sp.booking).data;
  const from = view === "week" ? addDays(date, -((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7)) : date; // weeks start Monday
  const days = view === "week" ? Array.from({ length: 7 }, (_, i) => addDays(from, i)) : [date];

  const { bookings, staff, hours } = await withUser(user.id, async (c) => {
    // RLS already limits staff to their own bookings.
    const { rows: bookings } = await c.query<Row>(
      `select b.id, b.staff_id, b.status, to_char(b.start_at at time zone $4, 'YYYY-MM-DD') d,
              to_char(b.start_at at time zone $4, 'HH24:MI') s, to_char(b.end_at at time zone $4, 'HH24:MI') e,
              extract(epoch from b.end_at - b.start_at)::int / 60 len, c.name customer, v.name service
         from bookings b join customers c on c.tenant_id = b.tenant_id and c.id = b.customer_id
         join services v on v.tenant_id = b.tenant_id and v.id = b.service_id
        where b.tenant_id = $1 and b.status <> 'cancelled'
          and b.start_at >= $2::timestamp at time zone $4 and b.start_at < $3::timestamp at time zone $4
        order by b.start_at`,
      [tenant.id, from, addDays(from, days.length), tenant.timezone],
    );
    const [{ rows: staff }, { rows: [hours] }] = await Promise.all([
      c.query<{ id: string; name: string }>(
        "select id, name from staff where tenant_id = $1 and (is_active or id = any($2)) order by sort_order, name",
        [tenant.id, bookings.map((b) => b.staff_id)]),
      c.query("select to_char(min(open_time), 'HH24:MI') open, to_char(max(close_time), 'HH24:MI') close from business_hours where tenant_id = $1 and weekday = $2",
        [tenant.id, new Date(`${date}T00:00:00Z`).getUTCDay()]),
    ]);
    return { bookings, staff: all ? staff : staff.filter((s) => s.id === staffId), hours };
  });
  const names = new Map(staff.map((s) => [s.id, s.name]));

  const href = (p: Record<string, string | undefined>) =>
    `/app/calendar?${new URLSearchParams(Object.entries({ view, date, ...p }).filter((e): e is [string, string] => !!e[1]))}`;
  const step = view === "week" ? 7 : 1;

  // Day view axis: opening hours, stretched to fit any booking outside them, whole hours.
  const top = Math.floor(Math.min(mins(hours?.open ?? "09:00"), ...bookings.map((b) => mins(b.s))) / 60) * 60;
  const bottom = Math.ceil(Math.max(mins(hours?.close ?? "18:00"), ...bookings.map((b) => mins(b.s) + b.len)) / 60) * 60;
  const height = (bottom - top) * PPM;

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto font-heading text-3xl">
          {view === "week" ? `Week of ${formatDate(from)}` : formatDate(date)}
        </h1>
        <Link href={href({ date: addDays(date, -step) })} className={buttonVariants({ variant: "outline", size: "sm" })} aria-label="Previous">←</Link>
        <Link href={href({ date: today })} className={buttonVariants({ variant: "outline", size: "sm" })}>Today</Link>
        <Link href={href({ date: addDays(date, step) })} className={buttonVariants({ variant: "outline", size: "sm" })} aria-label="Next">→</Link>
        <Link href={href({ view: "day" })} className={buttonVariants({ variant: view === "day" ? "default" : "ghost", size: "sm" })}>Day</Link>
        <Link href={href({ view: "week" })} className={buttonVariants({ variant: view === "week" ? "default" : "ghost", size: "sm" })}>Week</Link>
        {can("bookings:create") && <Link href="/app/bookings/new" className={buttonVariants({ size: "sm" })}>New booking</Link>}
      </div>
      <p className="text-sm text-muted-foreground">Times in {tenant.timezone.replaceAll("_", " ")}.</p>

      {view === "day" ? (
        staff.length === 0 ? <p className="text-muted-foreground">No staff yet.</p> : (
          <div className="overflow-x-auto">
            <div className="grid" style={{ gridTemplateColumns: `3rem repeat(${staff.length}, minmax(9rem, 1fr))` }}>
              <div />
              {staff.map((s) => <div key={s.id} className="border-b p-2 text-sm font-medium">{s.name}</div>)}
              <div className="relative text-xs text-muted-foreground" style={{ height }}>
                {Array.from({ length: (bottom - top) / 60 }, (_, i) => (
                  <span key={i} className="absolute" style={{ top: i * 60 * PPM }}>{String(top / 60 + i).padStart(2, "0")}:00</span>
                ))}
              </div>
              {staff.map((s) => (
                <div key={s.id} className="relative border-l"
                  style={{ height, backgroundImage: `repeating-linear-gradient(to bottom, var(--border) 0 1px, transparent 1px ${60 * PPM}px)` }}>
                  {bookings.filter((b) => b.staff_id === s.id).map((b) => (
                    <Link key={b.id} href={href({ booking: b.id })} scroll={false}
                      className={cn("absolute inset-x-1 overflow-hidden rounded-md border p-1 text-xs leading-tight",
                        b.status === "confirmed" ? "bg-primary text-primary-foreground" : "bg-muted",
                        b.status === "no_show" && "border-dashed border-destructive", b.id === bookingId && "ring-2 ring-ring")}
                      style={{ top: (mins(b.s) - top) * PPM, height: Math.max(b.len * PPM, 18) }}>
                      <span className="font-medium">{b.s} {b.customer}</span> · {b.service}
                    </Link>
                  ))}
                </div>
              ))}
            </div>
          </div>
        )
      ) : (
        <div className="grid gap-3 md:grid-cols-7">
          {days.map((d) => {
            const list = bookings.filter((b) => b.d === d);
            return (
              <section key={d} className={cn("grid content-start gap-1 rounded-lg border p-2", d === today && "border-primary")}>
                <Link href={href({ view: "day", date: d })} className="text-sm font-medium hover:underline">{formatDay(d)}</Link>
                {list.length === 0 && <p className="text-xs text-muted-foreground">—</p>}
                {list.map((b) => (
                  <Link key={b.id} href={href({ booking: b.id })} scroll={false}
                    className={cn("rounded-md p-1 text-xs hover:bg-muted", b.status !== "confirmed" && "text-muted-foreground", b.id === bookingId && "ring-2 ring-ring")}>
                    <span className="font-medium">{b.s}</span> {b.customer}
                    <span className="block text-muted-foreground">{b.service}{all && ` · ${names.get(b.staff_id)}`}</span>
                  </Link>
                ))}
              </section>
            );
          })}
        </div>
      )}

      {bookingId && <BookingPanel id={bookingId} ctx={ctx} closeHref={href({})} />}
    </div>
  );
}
