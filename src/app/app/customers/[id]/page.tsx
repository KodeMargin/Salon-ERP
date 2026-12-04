import Link from "next/link";
import { PageHeader, Panel, Tag } from "@/components/page-header";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ActionForm } from "@/components/action-form";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { requirePermission } from "@/lib/auth/server";
import { formatPhone } from "@/lib/country";
import { withUser } from "@/lib/db";
import { formatDateTime, formatPrice } from "@/lib/format";
import { buttonVariants } from "@/components/ui/button";
import { ALERTS, Alerts, STATUS_LABEL, UPCOMING } from "../../bookings/status";
import { SALE_STATUS, SALE_TONE } from "../../sales/data";
import { anonymiseCustomer, saveAlerts, saveCustomerNotes } from "../actions";

/** FR-46: visit history, total spent, no-shows, notes; FR-47 erasure. */
export default async function CustomerPage({ params }: PageProps<"/app/customers/[id]">) {
  const { user, tenant, can } = await requirePermission("customers:view");
  const check = "size-4 accent-primary";
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const { c, bookings, sales } = await withUser(user.id, async (db) => {
    const [{ rows: [c] }, { rows: bookings }, { rows: sales }] = await Promise.all([
      db.query("select * from customers where tenant_id = $1 and id = $2", [tenant.id, id]),
      db.query(
        `select b.id, b.start_at, to_char(b.start_at at time zone $3, 'YYYY-MM-DD') local_date, b.status, b.price, v.name service, s.name staff
           from bookings b join services v on v.tenant_id = b.tenant_id and v.id = b.service_id
           join staff s on s.tenant_id = b.tenant_id and s.id = b.staff_id
          where b.tenant_id = $1 and b.customer_id = $2 order by b.start_at desc`,
        [tenant.id, id, tenant.timezone]),
      // 1.53: RLS returns none without sales:view.
      db.query("select s.id, s.number, s.created_at, s.status, s.total, sale_owed(s) owed from sales s where s.tenant_id = $1 and s.customer_id = $2 order by s.created_at desc",
        [tenant.id, id]),
    ]);
    return { c, bookings, sales };
  });
  if (!c) notFound();
  const completed = bookings.filter((b) => b.status === "completed");
  const spent = completed.reduce((sum, b) => sum + Number(b.price), 0);
  const noShows = bookings.filter((b) => b.status === "no_show").length;
  const balance = sales.reduce((sum, s) => sum + Number(s.owed), 0);

  return (
    <Panel className="grid gap-6">
      <PageHeader title={c.name} back={{ href: "/app/customers", label: "Customers" }} description={
        <p className="flex flex-wrap gap-x-3">
          {c.email && <a href={`mailto:${c.email}`} className="hover:underline">{c.email}</a>}
          {c.phone && <a href={`tel:${c.phone}`} className="hover:underline">{formatPhone(c.phone)}</a>}
          {c.anonymised_at && <span>Personal data deleted on {formatDateTime(c.anonymised_at, tenant.timezone)}</span>}
        </p>
      }>
        {!c.anonymised_at && can("sales:create") && <Link href={`/app/checkout?customer=${c.id}`} className={buttonVariants({ variant: "outline" })}>New sale</Link>}
        {!c.anonymised_at && can("bookings:create") && <Link href={`/app/bookings/new?customer=${c.id}`} className={buttonVariants()}>New booking</Link>}
      </PageHeader>

      {/* Wide screens: figures, notes and erasure on the left, the visit history on the right. */}
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <div className="grid gap-6">
      <dl className="grid grid-cols-3 gap-2 text-center">
        {[["Visits", completed.length], ["Total spent", formatPrice(spent, tenant.currency)], ["No-shows", noShows]].map(([k, v]) => (
          <div key={k} className="rounded-lg border p-3"><dt className="text-sm text-muted-foreground">{k}</dt><dd className="text-xl font-medium">{v}</dd></div>
        ))}
      </dl>

      {balance > 0 && (
        <p role="status" className="flex items-center gap-2 rounded-lg bg-amber-100 px-3 py-2 text-sm text-amber-950">
          Owes <span className="font-medium">{formatPrice(balance, tenant.currency)}</span>. Take payment on the sale below.
        </p>
      )}
      <Alerts alerts={c.alerts} />
      {!c.anonymised_at && (
        <fieldset disabled={!can("customers:update")} className="contents">
        <ActionForm action={saveAlerts.bind(null, c.id)} submit="Save alerts">
          <fieldset className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
            <legend className="mb-2 font-medium">Alerts (shown whenever they&apos;re booked)</legend>
            {ALERTS.map((a) => (
              <label key={a} className="flex items-center gap-2">
                <input type="checkbox" name="alert" value={a} defaultChecked={c.alerts.includes(a)} className={check} /> {a}
              </label>
            ))}
          </fieldset>
          <label className="grid gap-2 text-sm font-medium">
            Other alerts, separated by commas
            <input name="custom" maxLength={400} defaultValue={c.alerts.filter((a: string) => !ALERTS.includes(a)).join(", ")}
              placeholder="Nut allergy, needs a ramp" className="h-9 rounded-lg border border-input px-3 font-normal" />
          </label>
        </ActionForm>
        <ActionForm action={saveCustomerNotes.bind(null, c.id)} submit="Save notes">
          <label className="grid gap-2 text-sm font-medium">
            Notes (allergies, preferences…)
            <Textarea name="notes" rows={3} maxLength={2000} defaultValue={c.notes ?? ""} className="font-normal" />
          </label>
        </ActionForm>
        </fieldset>
      )}
      {!c.anonymised_at && can("customers:delete") && (
        <section className="grid gap-2 rounded-lg border border-destructive/40 p-4">
          <h2 className="font-heading text-xl">Delete personal data</h2>
          <ActionForm action={anonymiseCustomer.bind(null, c.id)} submit="Delete personal data">
            <p className="text-sm text-muted-foreground">
              For a GDPR erasure request. Removes the name, email, phone, notes and booking notes. Bookings stay in your history as “Deleted customer”. This can&apos;t be undone.
            </p>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="confirm" value="yes" required className="size-4 accent-destructive" /> I understand, delete {c.name}&apos;s data
            </label>
          </ActionForm>
        </section>
      )}
      </div>

      <div className="grid gap-6">
      {sales.length > 0 && (
        <section className="grid gap-2">
          <h2 className="font-heading text-xl">Sales</h2>
          <ul className="grid gap-1">
            {sales.map((s) => (
              <li key={s.id}>
                <Link href={`/app/sales/${s.id}`} className="flex flex-wrap items-center gap-2 rounded-md p-1 text-sm hover:bg-muted">
                  <span className="font-medium">Invoice {s.number}</span>
                  {formatDateTime(s.created_at, tenant.timezone)} · {formatPrice(s.total, tenant.currency)}
                  <Tag tone={SALE_TONE[s.status]}>{SALE_STATUS[s.status]}</Tag>
                  {Number(s.owed) > 0 && <span className="ml-auto text-destructive">{formatPrice(s.owed, tenant.currency)} owed</span>}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="grid gap-2">
        <h2 className="font-heading text-xl">History</h2>
        {bookings.length === 0 && <p className="text-muted-foreground">No bookings.</p>}
        <ul className="grid gap-1">
          {bookings.map((b) => (
            <li key={b.id}>
              <Link href={`/app/calendar?date=${b.local_date}&booking=${b.id}`} className="flex flex-wrap items-center gap-2 rounded-md p-1 text-sm hover:bg-muted">
                <span className="font-medium">{formatDateTime(b.start_at, tenant.timezone)}</span>
                {b.service} with {b.staff} · {formatPrice(b.price, tenant.currency)}
                <Badge variant={UPCOMING.includes(b.status) ? "default" : "secondary"}>{STATUS_LABEL[b.status]}</Badge>
              </Link>
            </li>
          ))}
        </ul>
      </section>
      </div>
      </div>
    </Panel>
  );
}
