import { Plus, UserPlus } from "lucide-react";
import Link from "next/link";
import { PageHeader, Panel, Segmented, StickyHead } from "@/components/page-header";
import { z } from "zod";
import { SelectField } from "@/components/action-form";
import { Button, buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireFeaturePermission } from "@/lib/auth/server";
import { addDays, localDate } from "@/lib/availability";
import { withUser } from "@/lib/db";
import { formatDateTime, formatPrice } from "@/lib/format";
import { BookingModal } from "./booking-modal";
import { BookingDetail, STATUS_LABEL } from "./panel";
import { STATUSES, StatusPill } from "./status";

const dateInput = "h-9 rounded-lg border border-input bg-card shadow-[0_1px_2px_rgb(60_20_30/0.04)] px-3";

/** FR-38: list with date range, staff and status filters, all in the URL. */
export default async function BookingsPage({ searchParams }: PageProps<"/app/bookings">) {
  const ctx = await requireFeaturePermission("bookings", "bookings:view", "my-bookings:view");
  const { user, tenant, can } = ctx;
  const sp = await searchParams;
  const today = localDate(new Date(), tenant.timezone);
  const from = z.iso.date().safeParse(sp.from).data ?? today;
  const to = z.iso.date().safeParse(sp.to).data ?? addDays(from, 30);
  const staffId = z.uuid().safeParse(sp.staff).data ?? null;
  const status = z.enum(STATUSES).safeParse(sp.status).data ?? null;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const escapedQ = q.replace(/[\\%_]/g, "\\$&");
  const bookingId = z.uuid().safeParse(sp.booking).data;

  const { rows, staff } = await withUser(user.id, async (c) => {
    const [{ rows }, { rows: staff }] = await Promise.all([
      c.query(
        `select b.id, b.start_at, b.status, b.price, a.source, c.name customer, v.name service, v.price_from, s.name staff
           from bookings b join appointments a on a.tenant_id = b.tenant_id and a.id = b.appointment_id
           join customers c on c.tenant_id = b.tenant_id and c.id = b.customer_id
           join services v on v.tenant_id = b.tenant_id and v.id = b.service_id
           join staff s on s.tenant_id = b.tenant_id and s.id = b.staff_id
          where b.tenant_id = $1 and b.start_at >= $2::timestamp at time zone $4 and b.start_at < ($3::date + 1)::timestamp at time zone $4
            and ($5::uuid is null or b.staff_id = $5) and ($6::text is null or b.status = $6)
            and ($7::text = '' or c.name ilike '%' || $7 || '%' escape '\\' or coalesce(c.email, '') ilike '%' || $7 || '%' escape '\\' or coalesce(c.phone, '') ilike '%' || $7 || '%' escape '\\' or v.name ilike '%' || $7 || '%' escape '\\')
          order by b.start_at limit 500`,
        [tenant.id, from, to, tenant.timezone, staffId, status, escapedQ],
      ),
      c.query("select id, name from staff where tenant_id = $1 order by sort_order, name", [tenant.id]),
    ]);
    return { rows, staff };
  });
  const query = { from, to, ...(staffId && { staff: staffId }), ...(status && { status }), ...(q && { q }) };

  return (
    <div className="grid gap-3">
      <StickyHead>
      <PageHeader title="Bookings">
        {can("bookings:create") && (
          <div className="flex items-center gap-2">
            <Link href="/app/bookings/new?walkin=1" className={buttonVariants({ variant: "outline", size: "sm", className: "gap-1.5" })}><UserPlus className="size-3.5" /> Walk-in</Link>
            <Link href="/app/bookings/new" className={buttonVariants({ size: "sm", className: "gap-1.5" })}><Plus className="size-3.5" /> New booking</Link>
          </div>
        )}
        <Segmented label="Mode" options={[
          { href: "/app/bookings", label: "List mode", active: true },
          { href: "/app/calendar", label: "Calendar mode", active: false },
        ]} />
      </PageHeader>
      <form className="flex flex-wrap items-end gap-2 text-sm">
        <label className="grid gap-1">Search <input type="search" name="q" defaultValue={q} placeholder="Customer or service…" className={dateInput} /></label>
        <label className="grid gap-1">From <input type="date" name="from" defaultValue={from} className={dateInput} /></label>
        <label className="grid gap-1">To <input type="date" name="to" defaultValue={to} className={dateInput} /></label>
        {can("bookings:view") && (
          <div className="w-40"><SelectField label="Staff" name="staff" defaultValue={staffId ?? ""} options={[{ value: "", label: "All staff" }, ...staff.map((s) => ({ value: s.id, label: s.name }))]} /></div>
        )}
        <div className="w-36"><SelectField label="Status" name="status" defaultValue={status ?? ""} options={[{ value: "", label: "Any status" }, ...Object.entries(STATUS_LABEL).map(([value, label]) => ({ value, label }))]} /></div>
        <Button type="submit" variant="outline">Filter</Button>
      </form>
      </StickyHead>
      <Panel className="grid gap-4">

      {rows.length === 0 ? <p className="text-muted-foreground">No bookings match.</p> : (
        <Table>
          <TableHeader>
            <TableRow><TableHead>When</TableHead><TableHead>Customer</TableHead><TableHead>Service</TableHead><TableHead>Staff</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Price</TableHead></TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((b) => (
              <TableRow key={b.id} data-state={b.id === bookingId ? "selected" : undefined}>
                <TableCell><Link href={`/app/bookings/${b.id}`} scroll={false} className="font-medium hover:underline">{formatDateTime(b.start_at, tenant.timezone)}</Link></TableCell>
                <TableCell>{b.customer}</TableCell>
                <TableCell>{b.service}</TableCell>
                <TableCell>{b.staff}</TableCell>
                <TableCell><StatusPill status={b.status} /></TableCell>
                <TableCell className="text-right">{formatPrice(b.price, tenant.currency, b.price_from)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {rows.length === 500 && <p className="text-sm text-muted-foreground">Showing the first 500. Narrow the dates to see the rest.</p>}

      {bookingId && <BookingModal closeHref={`/app/bookings?${new URLSearchParams(query)}`}><BookingDetail id={bookingId} ctx={ctx} /></BookingModal>}
      </Panel>
    </div>
  );
}
