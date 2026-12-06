import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { addDays, localDate, type Slot } from "@/lib/availability";
import { formatPhone } from "@/lib/country";
import { formatDay, formatTime } from "@/lib/format";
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

/** Next 14 bookable days as links, plus a date input for anything further out (works without JS). hidden: the other query params. */
export function DatePicker({ t, selected, href, hidden }: {
  t: PublicTenant; selected?: string; href: (date: string) => string; hidden: [string, string][];
}) {
  const today = localDate(new Date(), t.timezone);
  const last = addDays(today, t.max_advance_days);
  const days = Array.from({ length: Math.min(14, t.max_advance_days + 1) }, (_, i) => addDays(today, i));
  return (
    <div className="grid gap-3">
      <div className="flex gap-2 overflow-x-auto pb-1">
        {days.map((d) => (
          <Link key={d} href={href(d)} scroll={false} aria-current={d === selected ? "date" : undefined}
            className={cn(buttonVariants({ variant: d === selected ? "default" : "outline" }), "h-auto shrink-0 flex-col px-3 py-2")}>
            <span className="text-xs">{formatDay(d).split(" ")[0]}</span>
            <span>{formatDay(d).split(" ").slice(1).join(" ")}</span>
          </Link>
        ))}
      </div>
      <form className="flex items-end gap-2">
        {hidden.map(([k, v], i) => <input key={i} type="hidden" name={k} value={v} />)}
        <label className="grid gap-1 text-sm">
          Another date
          <input type="date" name="date" min={today} max={last} defaultValue={selected} required className="h-8 rounded-lg border border-input bg-card shadow-[0_1px_2px_rgb(60_20_30/0.04)] px-2" />
        </label>
        <button type="submit" className={buttonVariants({ variant: "outline" })}>Show times</button>
      </form>
    </div>
  );
}

export function SlotList({ slots, tz, selected, href }: { slots: Slot[]; tz: string; selected?: string; href: (iso: string) => string }) {
  if (!slots.length) return <p className="text-muted-foreground">No free times on this day. Try another date.</p>;
  return (
    <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
      {slots.map((s) => {
        const iso = s.start.toISOString();
        return (
          <Link key={iso} href={href(iso)} scroll={false} className={buttonVariants({ variant: iso === selected ? "default" : "outline" })}>
            {formatTime(s.start, tz)}
          </Link>
        );
      })}
    </div>
  );
}
