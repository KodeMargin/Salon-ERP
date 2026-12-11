import { ChevronLeft, ChevronRight, Footprints, Plus } from "lucide-react";
import Link from "next/link";
import { z } from "zod";
import { cn } from "cn";
import { ActionForm, Field, SelectField } from "@/components/action-form";
import { FormDialog } from "@/components/form-dialog";
import { PageHeader, Panel, Segmented } from "@/components/page-header";
import { buttonVariants } from "@/components/ui/button";
import { requireFeaturePermission } from "@/lib/auth/server";
import { addDays, localDate } from "@/lib/availability";
import { withUser } from "@/lib/db";
import { formatPrice, tzCity, tzOffset } from "@/lib/format";
import { addBlock, deleteBlock } from "../bookings/actions";
import { BookingModal } from "../bookings/booking-modal";
import { BookingDetail } from "../bookings/panel";
import { OPEN, STATUS_CARD, StatusPill } from "../bookings/status";
import { CalendarDnd } from "./dnd";
import { MiniCalendar, UpNextToday } from "../rail";

const PPM = 1.6; // pixels per minute
const mins = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const hourLabel = (h: number) => `${String(h % 12 || 12).padStart(2, "0")}:00 ${h < 12 ? "AM" : "PM"}`;
type Row = {
  id: string; staff_id: string; staff: string; status: string; d: string; s: string; e: string; len: number;
  customer: string; service: string; price: string; price_from: boolean; alerts: boolean;
};
type Block = { id: string; staff_id: string | null; staff: string | null; reason: string; note: string | null; d: string; s: string; e: string; len: number };
const REASONS = { break: "Break", meeting: "Meeting", other: "Blocked" } as Record<string, string>;

/** FR-37: week view (a column per day) and day view (a column per staff member), in the salon's time zone. Without bookings:view, only your own. */
export default async function CalendarPage({ searchParams }: PageProps<"/app/calendar">) {
  const ctx = await requireFeaturePermission("bookings", "bookings:view", "my-bookings:view");
  const { user, tenant, can, staffId } = ctx;
  const all = can("bookings:view");
  const sp = await searchParams;
  const today = localDate(new Date(), tenant.timezone);
  const view = sp.view === "day" ? "day" : "week";
  const date = z.iso.date().safeParse(sp.date).data ?? today;
  const bookingId = z.uuid().safeParse(sp.booking).data;
  const from = view === "week" ? addDays(date, -((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7)) : date; // weeks start Monday
  const days = view === "week" ? Array.from({ length: 7 }, (_, i) => addDays(from, i)) : [date];

  const { bookings, staff, hours, blocks, snap } = await withUser(user.id, async (c) => {
    // RLS already limits staff to their own bookings.
    const { rows: bookings } = await c.query<Row>(
      `select b.id, b.staff_id, s.name staff, b.status, to_char(b.start_at at time zone $4, 'YYYY-MM-DD') d,
              to_char(b.start_at at time zone $4, 'HH24:MI') s, to_char(b.end_at at time zone $4, 'HH24:MI') e,
              extract(epoch from b.end_at - b.start_at)::int / 60 len, c.name customer, v.name service, b.price, v.price_from,
              cardinality(c.alerts) > 0 alerts
         from bookings b join customers c on c.tenant_id = b.tenant_id and c.id = b.customer_id
         join services v on v.tenant_id = b.tenant_id and v.id = b.service_id
         join staff s on s.tenant_id = b.tenant_id and s.id = b.staff_id
        where b.tenant_id = $1 and b.status <> 'cancelled'
          and b.start_at >= $2::timestamp at time zone $4 and b.start_at < $3::timestamp at time zone $4
        order by b.start_at`,
      [tenant.id, from, addDays(from, days.length), tenant.timezone],
    );
    const [{ rows: staff }, { rows: [hours] }, { rows: blocks }, { rows: [rules] }] = await Promise.all([
      c.query<{ id: string; name: string }>(
        "select id, name from staff where tenant_id = $1 and (is_active or id = any($2)) order by sort_order, name",
        [tenant.id, bookings.map((b) => b.staff_id)]),
      // Day view: that weekday's hours. Week view: the widest span of the week.
      c.query(
        `select to_char(min(open_time), 'HH24:MI') open, to_char(max(close_time), 'HH24:MI') close
           from business_hours where tenant_id = $1 and ($2::int is null or weekday = $2)`,
        [tenant.id, view === "day" ? new Date(`${date}T00:00:00Z`).getUTCDay() : null]),
      // 1.24. Single-day blocks; one across midnight shows on its first day.
      c.query<Block>(
        `select k.id, k.staff_id, s.name staff, k.reason, k.note, to_char(k.start_at at time zone $4, 'YYYY-MM-DD') d,
                to_char(k.start_at at time zone $4, 'HH24:MI') s, to_char(k.end_at at time zone $4, 'HH24:MI') e,
                extract(epoch from k.end_at - k.start_at)::int / 60 len
           from blocks k left join staff s on s.tenant_id = k.tenant_id and s.id = k.staff_id
          where k.tenant_id = $1 and k.start_at >= $2::timestamp at time zone $4 and k.start_at < $3::timestamp at time zone $4
          order by k.start_at`,
        [tenant.id, from, addDays(from, days.length), tenant.timezone]),
      c.query("select slot_interval_min from tenants where id = $1", [tenant.id]),
    ]);
    const mine = all ? staff : staff.filter((s) => s.id === staffId);
    return { bookings, staff: mine, hours, blocks: blocks.filter((k) => all || !k.staff_id || k.staff_id === staffId), snap: rules.slot_interval_min as number };
  });

  const href = (p: Record<string, string | undefined>) =>
    `/app/calendar?${new URLSearchParams(Object.entries({ view, date, ...p }).filter((e): e is [string, string] => !!e[1]))}`;
  const step = view === "week" ? 7 : 1;

  // Axis: opening hours, stretched to fit any booking outside them, whole hours.
  const top = Math.floor(Math.min(mins(hours?.open ?? "09:00"), ...bookings.map((b) => mins(b.s)), ...blocks.map((k) => mins(k.s))) / 60) * 60;
  const bottom = Math.min(24 * 60, Math.ceil(Math.max(mins(hours?.close ?? "18:00"), ...bookings.map((b) => mins(b.s) + b.len), ...blocks.map((k) => mins(k.s) + k.len)) / 60) * 60);
  const height = (bottom - top) * PPM;
  const now = new Intl.DateTimeFormat("en-GB", { timeZone: tenant.timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());
  const nowTop = mins(now) >= top && mins(now) <= bottom ? (mins(now) - top) * PPM : null;

  // Week: a column per day. Day: a column per staff member.
  const columns = view === "week"
    ? days.map((d) => ({ key: d, date: d, staffId: undefined, today: d === today, rows: bookings.filter((b) => b.d === d), blocks: blocks.filter((k) => k.d === d), head: (
        <Link href={href({ view: "day", date: d })} className="grid justify-items-center gap-0.5 py-3">
          <span className={cn("text-lg font-medium tabular-nums", d === today && "text-brand")}>{Number(d.slice(8))}</span>
          <span className={cn("text-xs text-muted-foreground", d === today && "text-brand")}>
            {new Date(`${d}T00:00:00Z`).toLocaleDateString("en", { weekday: "short", timeZone: "UTC" })}
          </span>
        </Link>
      ) }))
    : staff.map((s) => ({ key: s.id, date, staffId: s.id, today: date === today, rows: bookings.filter((b) => b.staff_id === s.id),
        blocks: blocks.filter((k) => !k.staff_id || k.staff_id === s.id), head: (
        <p className="truncate py-4 text-center text-sm font-medium">{s.name}</p>
      ) }));
  const monthLabel = new Date(`${date}T00:00:00Z`).toLocaleDateString("en", { month: "long", year: "numeric", timeZone: "UTC" });

  return (
    // xl: the page fits the viewport (header 4rem + main padding 2rem), and the calendar and the rail scroll on their own.
    <div className="grid items-start gap-4 xl:h-[calc(100dvh-6rem)] xl:grid-cols-[minmax(0,1fr)_340px] xl:grid-rows-[minmax(0,1fr)] xl:items-stretch">
      <Panel className="grid min-w-0 gap-4 xl:flex xl:min-h-0 xl:flex-col">
        <PageHeader title="Booking calendar">
          <Segmented label="Mode" options={[
            { href: "/app/bookings", label: "List mode", active: false },
            { href: href({}), label: "Calendar mode", active: true },
          ]} />
        </PageHeader>

        <div className="flex flex-wrap items-center gap-3">
          <div className="mr-auto flex items-center gap-1">
            <p className="mr-2 font-medium">{view === "week" ? monthLabel : new Date(`${date}T00:00:00Z`).toLocaleDateString("en", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })}</p>
            <Link href={href({ date: addDays(date, -step) })} className="grid size-8 place-items-center rounded-full hover:bg-muted" aria-label="Previous"><ChevronLeft className="size-4" /></Link>
            <Link href={href({ date: addDays(date, step) })} className="grid size-8 place-items-center rounded-full hover:bg-muted" aria-label="Next"><ChevronRight className="size-4" /></Link>
            {date !== today && <Link href={href({ date: today })} className={buttonVariants({ variant: "ghost", size: "sm" })}>Today</Link>}
          </div>
          <Segmented label="View" options={[
            { href: href({ view: "day" }), label: "Daily", active: view === "day" },
            { href: href({ view: "week" }), label: "Weekly", active: view === "week" },
          ]} />
          {can("bookings:update") && (
            <FormDialog label="Block time" title="Block time" variant="outline" description="Breaks and meetings: nobody can book the time.">
              <ActionForm action={addBlock} submit="Block time">
                <SelectField label="Who" name="staffId" options={[{ value: "", label: "Whole salon" }, ...staff.map((s) => ({ value: s.id, label: s.name }))]} />
                <Field label="Date" name="date" type="date" defaultValue={date} required />
                <div className="grid grid-cols-2 gap-2">
                  <Field label="From" name="from" type="time" required />
                  <Field label="To" name="to" type="time" required />
                </div>
                <SelectField label="Reason" name="reason" options={Object.entries(REASONS).map(([value, label]) => ({ value, label: label === "Blocked" ? "Other" : label }))} />
                <Field label="Note (optional)" name="note" maxLength={200} />
              </ActionForm>
            </FormDialog>
          )}
          {can("bookings:create") && (
            <Link href="/app/bookings/new?walkin=1" className={buttonVariants({ variant: "outline" })}>Walk-in <Footprints /></Link>
          )}
          {can("bookings:create") && (
            <Link href="/app/bookings/new" className={buttonVariants({ className: "bg-foreground text-background hover:bg-foreground/90" })}>Add booking <Plus /></Link>
          )}
        </div>

        {columns.length === 0 ? <p className="text-muted-foreground">No staff yet.</p> : (
          <div className="overflow-auto rounded-2xl bg-card shadow-panel xl:min-h-0 xl:flex-1">
          <CalendarDnd top={top} ppm={PPM} snap={snap} canCreate={can("bookings:create")}>
            <div className="grid min-w-max" style={{ gridTemplateColumns: `5.5rem repeat(${columns.length}, minmax(8.5rem, 1fr))` }}>
              <div className="sticky top-0 left-0 z-30 grid content-center justify-items-center gap-0.5 border-b bg-card px-1 text-center text-xs text-muted-foreground" title={`Times in ${tenant.timezone.replaceAll("_", " ")}`}>
                <span className="max-w-full truncate font-medium text-foreground">{tzCity(tenant.timezone)}</span>
                <span className="tabular-nums">{tzOffset(tenant.timezone)}</span>
              </div>
              {columns.map((c) => (
                <div key={c.key} className={cn("sticky top-0 z-20 border-b border-l bg-card", c.today && view === "week" && "border-b-2 border-b-brand")}>{c.head}</div>
              ))}

              <div className="sticky left-0 z-10 bg-card text-xs text-muted-foreground" style={{ height }}>
                {Array.from({ length: (bottom - top) / 60 }, (_, i) => (
                  <span key={i} className={cn("absolute right-3", i === 0 ? "translate-y-1" : "-translate-y-1/2")} style={{ top: i * 60 * PPM }}>{hourLabel(top / 60 + i)}</span>
                ))}
              </div>
              {columns.map((c) => (
                <div key={c.key} data-col="" data-date={c.date} data-staff={c.staffId} className={cn("relative border-l", can("bookings:create") && "cursor-copy")}
                  style={{ height, backgroundImage: `repeating-linear-gradient(to bottom, var(--border) 0 1px, transparent 1px ${60 * PPM}px)` }}>
                  {c.today && nowTop !== null && (
                    <div className="pointer-events-none absolute inset-x-0 z-10 h-px bg-brand" style={{ top: nowTop }} aria-label={`Now, ${now}`}>
                      <span className="absolute -top-1 -left-1 size-2 rounded-full bg-brand" />
                    </div>
                  )}
                  {c.blocks.map((k) => (
                    <div key={k.id} data-block="" className="absolute inset-x-1 grid content-start gap-0.5 overflow-hidden rounded-xl border border-dashed bg-[repeating-linear-gradient(135deg,var(--muted)_0_6px,transparent_6px_12px)] p-2 text-xs text-muted-foreground"
                      style={{ top: (mins(k.s) - top) * PPM + 1, height: Math.max(k.len * PPM - 2, 22) }}>
                      <span className="font-medium">{REASONS[k.reason]}{!k.staff_id ? " · whole salon" : view === "week" && all ? ` · ${k.staff}` : ""}</span>
                      <span>{k.s}-{k.e}{k.note && ` · ${k.note}`}</span>
                      {can("bookings:update") && (
                        <form action={deleteBlock.bind(null, k.id)} className="mt-auto">
                          <button type="submit" className="cursor-pointer underline">Remove</button>
                        </form>
                      )}
                    </div>
                  ))}
                  {c.rows.map((b) => (
                    <Link key={b.id} href={`/app/bookings/${b.id}`} scroll={false}
                      data-booking={b.id} data-start={mins(b.s)} data-len={b.len} data-editable={can("bookings:update") && OPEN.includes(b.status) ? "" : undefined}
                      className={cn("absolute inset-x-1 grid content-start gap-1 overflow-hidden rounded-xl border p-2 text-xs leading-tight transition-colors",
                        STATUS_CARD[b.status], b.id === bookingId && "ring-2 ring-foreground", can("bookings:update") && OPEN.includes(b.status) && "cursor-grab")}
                      style={{ top: (mins(b.s) - top) * PPM + 1, height: Math.max(b.len * PPM - 2, 22) }}>
                      <span className="font-medium">{b.alerts && <span className="text-destructive" title="Has alerts">● </span>}{b.customer}</span>
                      <span className="text-muted-foreground tabular-nums">{b.s}-{b.e} · {b.service}</span>
                      <StatusPill status={b.status} />
                      <span className="mt-auto flex items-center justify-between gap-1 text-muted-foreground">
                        <span className="truncate">{view === "week" && all ? b.staff : ""}</span>
                        <span className="text-foreground tabular-nums">{formatPrice(b.price, tenant.currency, b.price_from)}</span>
                      </span>
                      {can("bookings:update") && OPEN.includes(b.status) && (
                        <span data-resize="" aria-hidden className="absolute inset-x-0 bottom-0 h-2 cursor-ns-resize" />
                      )}
                    </Link>
                  ))}
                </div>
              ))}
            </div>
          </CalendarDnd>
          </div>
        )}
      </Panel>

      <aside className="grid content-start gap-4 xl:min-h-0 xl:overflow-y-auto">
        <MiniCalendar date={date} today={today} hrefFor={(d) => href({ date: d, booking: undefined })} />
        <UpNextToday ctx={ctx} />
      </aside>

      {/* ?booking= (the redirect after adding one, email links): the same modal, over this page */}
      {bookingId && <BookingModal closeHref={href({})}><BookingDetail id={bookingId} ctx={ctx} /></BookingModal>}
    </div>
  );
}
