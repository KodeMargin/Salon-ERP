import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { cn } from "cn";
import { Panel } from "@/components/page-header";
import { buttonVariants } from "@/components/ui/button";
import type { TenantContext } from "@/lib/auth/server";
import { withUser } from "@/lib/db";
import { formatDateTime, formatPrice } from "@/lib/format";
import { StatusPill } from "./bookings/status";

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
  const nav = "grid size-9 place-items-center rounded-full hover:bg-muted";

  return (
    <Panel className="grid gap-3">
      <div className="flex items-center">
        <Link href={hrefFor(month(-1))} className={nav} aria-label="Previous month"><ChevronLeft className="size-4" /></Link>
        <p className="flex-1 text-center text-sm font-semibold">{label}</p>
        <Link href={hrefFor(month(1))} className={cn(nav, "ring-1 ring-border")} aria-label="Next month"><ChevronRight className="size-4" /></Link>
      </div>
      <div className="grid grid-cols-7 gap-y-1 text-center text-xs">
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
                "mx-auto grid size-8 place-items-center rounded-full text-[13px] hover:bg-muted",
                d < today && "text-muted-foreground",
                d === today && "ring-1 ring-foreground",
                d === date && "bg-foreground font-semibold text-background hover:bg-foreground",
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

/** The latest upcoming bookings to come in (online or added by staff). RLS limits staff to their own. */
export async function NewBookings({ ctx, hrefFor }: { ctx: TenantContext; hrefFor: (id: string) => string }) {
  const { user, tenant } = ctx;
  const rows = await withUser(user.id, async (c) => (await c.query(
    `select b.id, b.start_at, b.status, b.price, a.source, v.price_from, v.name service, s.name staff, c.name customer,
            b.created_at > now() - interval '1 day' fresh
       from bookings b join appointments a on a.tenant_id = b.tenant_id and a.id = b.appointment_id
       join services v on v.tenant_id = b.tenant_id and v.id = b.service_id
       join staff s on s.tenant_id = b.tenant_id and s.id = b.staff_id
       join customers c on c.tenant_id = b.tenant_id and c.id = b.customer_id
      where b.tenant_id = $1 and b.start_at >= now() and b.status <> 'cancelled'
      order by b.created_at desc limit 4`, [tenant.id])).rows);

  return (
    <Panel className="grid content-start gap-4">
      <h2 className="text-lg font-semibold text-primary">New bookings</h2>
      {rows.length === 0 && <p className="text-sm text-muted-foreground">No upcoming bookings yet.</p>}
      {rows.map((b) => (
        <article key={b.id} className="grid gap-2 border-b pb-4 last:border-0 last:pb-0">
          <div className="flex items-center gap-2 text-xs font-medium text-primary">
            <CalendarDays className="size-4" />
            {formatDateTime(b.start_at, tenant.timezone)}
            {b.fresh && <span className="ml-auto rounded-md bg-primary px-2 py-0.5 text-[11px] text-primary-foreground">New</span>}
          </div>
          <div className="flex items-baseline gap-2 text-sm">
            <span className="text-muted-foreground">Price</span>
            <span className="font-semibold">{formatPrice(b.price, tenant.currency, b.price_from)}</span>
            <StatusPill status={b.status} className="ml-auto" />
          </div>
          <div className="flex items-center gap-3 rounded-2xl bg-muted p-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-card text-sm font-semibold text-primary">{b.customer.charAt(0)}</span>
            <span className="grid min-w-0 text-sm">
              <span className="truncate font-medium">{b.service}</span>
              <span className="truncate text-xs text-muted-foreground">{b.customer} · with {b.staff}{b.source === "online" ? " · online" : ""}</span>
            </span>
          </div>
          <Link href={hrefFor(b.id)} scroll={false} className={buttonVariants({ variant: "outline", size: "sm", className: "justify-self-end" })}>View booking</Link>
        </article>
      ))}
      <Link href="/app/bookings" className={buttonVariants({ variant: "outline", className: "w-full" })}>All bookings</Link>
    </Panel>
  );
}
