import { ChevronLeft, ChevronRight, Clock } from "lucide-react";
import Link from "next/link";
import { cn } from "cn";
import { Panel } from "@/components/page-header";
import { buttonVariants } from "@/components/ui/button";
import type { TenantContext } from "@/lib/auth/server";
import { withUser } from "@/lib/db";
import { formatPrice, formatTime } from "@/lib/format";
import { OPEN, StatusPill } from "./bookings/status";

const pad = (n: number) => String(n).padStart(2, "0");

/** Month grid for `date`'s month. `hrefFor` builds each link (a day, or the 1st of the next/previous month). */
export function MiniCalendar({ date, today, hrefFor }: { date: string; today: string; hrefFor: (d: string) => string }) {
  const [y, m] = date.split("-").map(Number);
  const lead = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(); // Sunday first, as in the design
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const month = (offset: number) => {
    const d = new Date(Date.UTC(y, m - 1 + offset, 1));
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-01`;
  };
  const label = new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en", { month: "long", year: "numeric", timeZone: "UTC" });
  const nav = "grid size-8 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground";

  return (
    <Panel className="grid gap-3">
      <div className="flex items-center">
        <Link href={hrefFor(month(-1))} className={nav} aria-label="Previous month"><ChevronLeft strokeWidth={1.5} className="size-4" /></Link>
        <p className="flex-1 text-center text-sm font-medium">{label}</p>
        <Link href={hrefFor(month(1))} className={nav} aria-label="Next month"><ChevronRight strokeWidth={1.5} className="size-4" /></Link>
      </div>
      <div className="grid grid-cols-7 gap-y-1 text-center text-xs tabular-nums">
        {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((d) => <span key={d} className="py-1 text-muted-foreground">{d}</span>)}
        {Array.from({ length: lead }, (_, i) => <span key={`b${i}`} />)}
        {Array.from({ length: days }, (_, i) => {
          const d = `${y}-${pad(m)}-${pad(i + 1)}`;
          return (
            <Link
              key={d}
              href={hrefFor(d)}
              aria-current={d === date ? "date" : undefined}
              className={cn(
                "mx-auto grid size-8 place-items-center rounded-full text-sm transition-colors hover:bg-muted",
                d < today && "text-muted-foreground",
                d === today && "font-medium text-brand",
                d === date && "bg-primary font-medium text-primary-foreground hover:bg-primary",
              )}
            >
              {i + 1}
            </Link>
          );
        })}
      </div>
    </Panel>
  );
}

/** Today's bookings that haven't finished yet, soonest first (in progress counts). RLS limits staff to their own. */
export async function UpNextToday({ ctx }: { ctx: TenantContext }) {
  const { user, tenant } = ctx;
  const rows = await withUser(user.id, async (c) => (await c.query(
    `select b.id, b.start_at, b.end_at, b.status, b.price, a.source, v.price_from, v.name service, s.name staff, c.name customer,
            b.start_at <= now() now
       from bookings b join appointments a on a.tenant_id = b.tenant_id and a.id = b.appointment_id
       join services v on v.tenant_id = b.tenant_id and v.id = b.service_id
       join staff s on s.tenant_id = b.tenant_id and s.id = b.staff_id
       join customers c on c.tenant_id = b.tenant_id and c.id = b.customer_id
      where b.tenant_id = $1 and b.status = any($3) and b.end_at > now()
        and b.start_at < ((now() at time zone $2)::date + 1)::timestamp at time zone $2
      order by b.start_at, s.sort_order limit 5`, [tenant.id, tenant.timezone, OPEN])).rows);

  return (
    <Panel className="grid content-start gap-4">
      <h2 className="font-heading text-2xl font-medium tracking-tight">Up next today</h2>
      {rows.length === 0 && <p className="text-sm text-muted-foreground">Nothing else booked today.</p>}
      {rows.map((b) => (
        <article key={b.id} className="grid gap-2 border-b pb-4 last:border-0 last:pb-0">
          <div className="flex items-center gap-2 text-sm tabular-nums">
            <Clock strokeWidth={1.5} className="size-4 text-muted-foreground" />
            <span className="font-medium">{formatTime(b.start_at, tenant.timezone)}</span>
            <span className="text-muted-foreground">– {formatTime(b.end_at, tenant.timezone)}</span>
            {b.now && <span className="text-brand">Now</span>}
            <StatusPill status={b.status} className="ml-auto" />
          </div>
          <div className="flex items-center gap-3 rounded-xl bg-muted p-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-card text-lg text-foreground">{b.customer.charAt(0)}</span>
            <span className="grid min-w-0 text-sm">
              <span className="truncate font-medium">{b.service}</span>
              <span className="truncate text-xs text-muted-foreground">{b.customer} · with {b.staff}{b.source === "online" ? " · online" : ""}</span>
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="tabular-nums text-muted-foreground">{formatPrice(b.price, tenant.currency, b.price_from)}</span>
            <Link href={`/app/bookings/${b.id}`} scroll={false} className={buttonVariants({ variant: "outline", size: "sm" })}>View booking</Link>
          </div>
        </article>
      ))}
      <Link href="/app/bookings" className={buttonVariants({ variant: "outline", className: "w-full" })}>All bookings</Link>
    </Panel>
  );
}
