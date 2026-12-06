import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { addDays, type Slot } from "@/lib/availability";
import { formatPhone } from "@/lib/country";
import { formatTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { PublicTenant } from "./data";

export function Unavailable({ t }: { t: PublicTenant }) {
  return (
    <div className="mx-auto grid max-w-xl gap-2 px-4 py-24 text-center">
      <h1 className="font-heading text-2xl">Online booking is temporarily unavailable</h1>
      {t.phone && <p className="text-muted-foreground">Call <a className="underline" href={`tel:${t.phone}`}>{formatPhone(t.phone)}</a> to book.</p>}
    </div>
  );
}

export const longDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
export const monthName = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en", { month: "long", year: "numeric", timeZone: "UTC" });
export const monthEnd = (m: string) => addDays(`${addMonth(m, 1)}-01`, -1);
export function addMonth(m: string, n: number) {
  const d = new Date(`${m}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
}
export const card = "rounded-2xl border bg-card transition-colors";

/** A month grid, Monday first. Days with free times are bold and tappable; the rest are greyed out. */
export function Calendar({ month, today, last, free, selected, monthHref, dayHref }: {
  month: string; today: string; last: string; free: Set<string>; selected?: string;
  monthHref: (m: string) => string; dayHref: (d: string) => string;
}) {
  const first = `${month}-01`;
  const lead = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7;
  const cells: (string | null)[] = [...Array(lead).fill(null)];
  for (let d = first; d <= monthEnd(month); d = addDays(d, 1)) cells.push(d);
  const prev = month > today.slice(0, 7) ? addMonth(month, -1) : null, next = month < last.slice(0, 7) ? addMonth(month, 1) : null;
  const arrow = "grid size-9 place-items-center rounded-full border hover:bg-muted";
  return (
    <div className={cn(card, "grid gap-4 p-4 sm:p-6")}>
      <div className="flex items-center justify-between">
        <h2 className="font-heading text-xl">{monthName(month)}</h2>
        <div className="flex gap-2">
          {prev ? <Link href={monthHref(prev)} scroll={false} aria-label="Previous month" className={arrow}><ChevronLeft className="size-4" /></Link>
            : <span className={cn(arrow, "opacity-30")}><ChevronLeft className="size-4" /></span>}
          {next ? <Link href={monthHref(next)} scroll={false} aria-label="Next month" className={arrow}><ChevronRight className="size-4" /></Link>
            : <span className={cn(arrow, "opacity-30")}><ChevronRight className="size-4" /></span>}
        </div>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-sm">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <span key={d} className="pb-2 text-xs text-muted-foreground">{d}</span>)}
        {cells.map((d, i) => {
          if (!d) return <span key={i} />;
          const n = Number(d.slice(8));
          const base = "mx-auto grid aspect-square w-full max-w-12 place-items-center rounded-full tabular-nums";
          if (!free.has(d)) return <span key={d} aria-disabled className={cn(base, "text-muted-foreground/40", d === today && "underline")}>{n}</span>;
          return (
            <Link key={d} href={dayHref(d)} aria-label={longDay(d)} aria-current={d === selected ? "date" : undefined}
              className={cn(base, "font-semibold hover:bg-primary/10", d === selected && "bg-primary text-primary-foreground hover:bg-primary", d === today && d !== selected && "ring-1 ring-primary/50")}>
              {n}
            </Link>
          );
        })}
      </div>
    </div>
  );
}

/** Step 4: the day's free times, grouped by part of the day, with the days before and after one tap away. */
export function TimeStep({ date, slots, tz, selected, prev, next, dayHref, slotHref, calendar }: {
  date: string; slots: Slot[]; tz: string; selected?: string; prev?: string; next?: string;
  dayHref: (d: string) => string; slotHref: (iso: string) => string; calendar: string;
}) {
  const hour = (s: Slot) => Number(s.start.toLocaleString("en-GB", { timeZone: tz, hour: "2-digit", hourCycle: "h23" }));
  const parts = [["Morning", 0, 12], ["Afternoon", 12, 17], ["Evening", 17, 24]] as const;
  const arrow = "grid size-9 place-items-center rounded-full border hover:bg-muted";
  return (
    <div className="grid gap-6">
      <div className="flex items-center gap-3">
        {prev ? <Link href={dayHref(prev)} scroll={false} aria-label="Previous free day" className={arrow}><ChevronLeft className="size-4" /></Link> : <span className={cn(arrow, "opacity-30")}><ChevronLeft className="size-4" /></span>}
        <div className="grid flex-1 text-center">
          <span className="font-medium">{longDay(date)}</span>
          <Link href={calendar} className="text-sm text-muted-foreground underline hover:text-foreground">Change date</Link>
        </div>
        {next ? <Link href={dayHref(next)} scroll={false} aria-label="Next free day" className={arrow}><ChevronRight className="size-4" /></Link> : <span className={cn(arrow, "opacity-30")}><ChevronRight className="size-4" /></span>}
      </div>
      {!slots.length && (
        <div className="grid justify-items-center gap-3 rounded-2xl bg-muted/50 p-6 text-center">
          <p className="text-muted-foreground">No free times on this day.</p>
          {next ? <Link href={dayHref(next)} scroll={false} className={buttonVariants()}>See {longDay(next)}</Link>
            : <Link href={calendar} scroll={false} className={buttonVariants({ variant: "outline" })}>Pick another date</Link>}
        </div>
      )}
      {parts.map(([label, a, b]) => {
        const list = slots.filter((s) => hour(s) >= a && hour(s) < b);
        if (!list.length) return null;
        return (
          <section key={label} className="grid gap-3">
            <h2 className="text-sm font-medium text-muted-foreground">{label}</h2>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 xl:grid-cols-5">
              {list.map((s) => {
                const iso = s.start.toISOString();
                return (
                  <Link key={iso} href={slotHref(iso)}
                    className={cn("rounded-xl border bg-card py-3 text-center text-sm font-medium tabular-nums transition-colors hover:border-primary hover:bg-primary/5", iso === selected && "border-primary bg-primary text-primary-foreground hover:bg-primary")}>
                    {formatTime(s.start, tz)}
                  </Link>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
