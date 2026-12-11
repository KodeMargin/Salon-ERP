import { CalendarDays, ChevronLeft, ChevronRight, Moon, Phone, Sun, Sunset } from "lucide-react";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { addDays, type Slot } from "@/lib/availability";
import { formatPhone } from "@/lib/country";
import { formatTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { PublicTenant } from "./data";

export function Unavailable({ t }: { t: PublicTenant }) {
  return (
    <div className="mx-auto grid max-w-md justify-items-center gap-3 px-4 py-20 text-center">
      <div className="grid size-12 place-items-center rounded-full bg-muted text-muted-foreground">
        <CalendarDays aria-hidden className="size-5" />
      </div>
      <h1 className="font-heading text-2xl font-medium tracking-tight">Online booking is temporarily unavailable</h1>
      {t.phone && (
        <p className="text-sm text-muted-foreground">
          Call{" "}
          <a className="inline-flex items-center gap-1 font-medium text-foreground underline underline-offset-4 hover:text-primary" href={`tel:${t.phone}`}>
            <Phone aria-hidden className="size-3.5" />
            {formatPhone(t.phone)}
          </a>{" "}
          to book your visit.
        </p>
      )}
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
export const card = "rounded-2xl border border-border/80 bg-card shadow-panel transition-colors";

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
  const arrow = "grid size-10 place-items-center rounded-full border border-border/80 bg-background transition-colors hover:border-primary/40 hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
  return (
    <div className={cn(card, "grid gap-5 p-4 sm:p-6")}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-heading text-xl font-medium tracking-tight sm:text-2xl">{monthName(month)}</h2>
        <div className="flex gap-2">
          {prev ? <Link href={monthHref(prev)} scroll={false} aria-label="Previous month" className={arrow}><ChevronLeft className="size-4" /></Link>
            : <span aria-disabled className={cn(arrow, "pointer-events-none opacity-30")}><ChevronLeft className="size-4" /></span>}
          {next ? <Link href={monthHref(next)} scroll={false} aria-label="Next month" className={arrow}><ChevronRight className="size-4" /></Link>
            : <span aria-disabled className={cn(arrow, "pointer-events-none opacity-30")}><ChevronRight className="size-4" /></span>}
        </div>
      </div>

      <div className="grid grid-cols-7 gap-1.5 text-center text-sm sm:gap-2">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
          <span key={d} className="pb-2 text-xs font-medium text-muted-foreground">{d}</span>
        ))}
        {cells.map((d, i) => {
          if (!d) return <span key={i} />;
          const n = Number(d.slice(8));
          const isToday = d === today;
          const isSelected = d === selected;
          const base = "relative mx-auto grid aspect-square min-h-10 w-full max-w-12 place-items-center rounded-xl text-sm tabular-nums transition-all";
          if (!free.has(d)) return (
            <span key={d} aria-disabled className={cn(base, "text-muted-foreground/35")}>
              <span>{n}</span>
              {isToday && <span aria-hidden className="absolute bottom-1.5 size-1 rounded-full bg-muted-foreground/50" />}
            </span>
          );
          return (
            <Link key={d} href={dayHref(d)} aria-label={longDay(d)} aria-current={isSelected ? "date" : undefined}
              className={cn(
                base,
                "font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                isSelected
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "bg-primary/[0.07] text-foreground hover:bg-primary hover:text-primary-foreground",
                isToday && !isSelected && "ring-1 ring-primary/60",
              )}>
              <span>{n}</span>
              {isToday && <span aria-hidden className={cn("absolute bottom-1.5 size-1 rounded-full", isSelected ? "bg-primary-foreground" : "bg-primary")} />}
            </Link>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-border/70 pt-3.5 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-2">
          <span aria-hidden className="size-3 rounded-sm bg-primary/15 ring-1 ring-primary/30" />
          <span>Available</span>
        </span>
        <span className="inline-flex items-center gap-2">
          <span aria-hidden className="size-3 rounded-sm ring-1 ring-primary/70" />
          <span>Today</span>
        </span>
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
  const parts = [
    ["Morning", 0, 12, Sun],
    ["Afternoon", 12, 17, Sunset],
    ["Evening", 17, 24, Moon],
  ] as const;
  const arrow = "grid size-10 shrink-0 place-items-center rounded-full border border-border/80 bg-background transition-colors hover:border-primary/40 hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
  return (
    <div className="grid gap-6">
      <div className={cn(card, "flex items-center gap-3 p-3 sm:p-4")}>
        {prev ? <Link href={dayHref(prev)} scroll={false} aria-label="Previous free day" className={arrow}><ChevronLeft className="size-4" /></Link>
          : <span aria-disabled className={cn(arrow, "pointer-events-none opacity-30")}><ChevronLeft className="size-4" /></span>}
        <div className="grid min-w-0 flex-1 justify-items-center gap-0.5 text-center">
          <span className="truncate font-medium text-foreground">{longDay(date)}</span>
          <Link href={calendar} className="inline-flex items-center gap-1 text-xs font-medium text-primary underline-offset-4 hover:underline">
            <CalendarDays aria-hidden className="size-3.5" />
            <span>Change date</span>
          </Link>
        </div>
        {next ? <Link href={dayHref(next)} scroll={false} aria-label="Next free day" className={arrow}><ChevronRight className="size-4" /></Link>
          : <span aria-disabled className={cn(arrow, "pointer-events-none opacity-30")}><ChevronRight className="size-4" /></span>}
      </div>

      {!slots.length && (
        <div className={cn(card, "grid justify-items-center gap-3 p-8 text-center")}>
          <p className="text-muted-foreground">No free times left on this day.</p>
          {next ? <Link href={dayHref(next)} scroll={false} className={buttonVariants()}>See {longDay(next)}</Link>
            : <Link href={calendar} scroll={false} className={buttonVariants({ variant: "outline" })}>Pick another date</Link>}
        </div>
      )}

      {parts.map(([label, a, b, Icon]) => {
        const list = slots.filter((s) => hour(s) >= a && hour(s) < b);
        if (!list.length) return null;
        return (
          <section key={label} className="grid gap-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="inline-flex items-center gap-2 text-sm font-medium text-foreground">
                <Icon aria-hidden className="size-4 text-muted-foreground" />
                <span>{label}</span>
              </h2>
              <span className="text-xs text-muted-foreground tabular-nums">{list.length} {list.length === 1 ? "slot" : "slots"}</span>
            </div>
            <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 xl:grid-cols-5">
              {list.map((s) => {
                const iso = s.start.toISOString();
                const active = iso === selected;
                return (
                  <Link key={iso} href={slotHref(iso)}
                    className={cn(
                      "flex min-h-11 items-center justify-center rounded-xl border text-sm font-medium tabular-nums transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                      active
                        ? "border-primary bg-primary text-primary-foreground shadow-sm"
                        : "border-border/80 bg-card text-foreground hover:border-primary hover:bg-primary/[0.06] hover:text-primary",
                    )}>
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
