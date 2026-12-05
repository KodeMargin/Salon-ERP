import { X } from "lucide-react";
import Link from "next/link";
import { ActionForm, Field, SelectField } from "@/components/action-form";
import { buttonVariants } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { TenantContext } from "@/lib/auth/server";
import { formatPhone } from "@/lib/country";
import { withUser } from "@/lib/db";
import { formatDateTime, formatDuration, formatPrice, formatTime } from "@/lib/format";
import { FORMULA_COLUMNS, FormulaForm, FormulaList, type Formula } from "../customers/formulas";
import { cancelFollowing, moveBooking, saveNote, setStatus } from "./actions";

import { Alerts, NEXT_STATUS, OPEN, StatusPill, UPCOMING } from "./status";

export { STATUS_LABEL } from "./status";

/** Booking detail drawer (FR-37/41, 1.26, 1.27): plain server-rendered aside, opened by ?booking=id, closed by a link. */
export async function BookingPanel({ id, ctx, closeHref }: { id: string; ctx: TenantContext; closeHref: string }) {
  const { user, tenant, can, staffId } = ctx;
  const data = await withUser(user.id, async (c) => {
    const [{ rows: [b] }, { rows: staff }] = await Promise.all([
      c.query(
        `select b.*, a.source, a.customer_note, a.internal_note, a.arrived_at, a.series_id,
                to_char(b.start_at at time zone $3, 'YYYY-MM-DD') local_date, to_char(b.start_at at time zone $3, 'HH24:MI') local_time,
                extract(epoch from b.end_at - b.start_at)::int / 60 duration_min,
                v.name service_name, v.price_from, s.name staff_name, c.id customer_id, c.name customer_name, c.email, c.phone, c.alerts,
                unseal(c.allergies) allergies, c.drink, unseal(c.sensitivities) sensitivities, ps.name preferred_staff,
                (select coalesce(json_agg(f order by f.created_at desc), '[]') from (
                   select ${FORMULA_COLUMNS} from client_formulas f left join staff fs on fs.id = f.staff_id
                    where f.tenant_id = b.tenant_id and f.customer_id = b.customer_id order by f.created_at desc limit 3) f) formulas,
                (select x.id from sales x where x.tenant_id = b.tenant_id and x.appointment_id = b.appointment_id and x.status <> 'void') sale_id,
                (select json_agg(json_build_object('id', x.id, 'start_at', x.start_at, 'service', xv.name, 'staff', xs.name, 'status', x.status) order by x.start_at)
                   from bookings x join services xv on xv.id = x.service_id join staff xs on xs.id = x.staff_id
                  where x.tenant_id = b.tenant_id and x.appointment_id = b.appointment_id and x.id <> b.id) others
           from bookings b join appointments a on a.tenant_id = b.tenant_id and a.id = b.appointment_id
           join services v on v.tenant_id = b.tenant_id and v.id = b.service_id
           join staff s on s.tenant_id = b.tenant_id and s.id = b.staff_id
           join customers c on c.tenant_id = b.tenant_id and c.id = b.customer_id
           left join staff ps on ps.tenant_id = c.tenant_id and ps.id = c.preferred_staff_id
          where b.tenant_id = $1 and b.id = $2`,
        [tenant.id, id, tenant.timezone],
      ),
      c.query("select id, name from staff where tenant_id = $1 and is_active order by sort_order, name", [tenant.id]),
    ]);
    return { b, staff };
  });
  const { b, staff } = data;
  // Mirrors setStatus(): any booking with bookings:update, your own with my-bookings:update.
  const canStatus = can("bookings:update") || (can("my-bookings:update") && b?.staff_id === staffId);
  const next = b && NEXT_STATUS[b.status];

  return (
    <aside className="fixed inset-y-2 right-2 z-40 grid w-[calc(100%-1rem)] max-w-md content-start gap-4 overflow-y-auto rounded-2xl bg-card p-5 shadow-[0_8px_24px_rgba(28,25,23,0.10)] ring-1 ring-foreground/[0.07]">
      <div className="flex items-center justify-between">
        <h2 className="font-heading text-2xl font-medium tracking-tight">Booking details</h2>
        <Link href={closeHref} scroll={false} className={buttonVariants({ variant: "ghost", size: "sm" })} aria-label="Close"><X strokeWidth={1.5} /></Link>
      </div>
      {!b ? <p className="text-muted-foreground">This booking doesn&apos;t exist or isn&apos;t yours.</p> : (
        <>
          <Alerts alerts={b.alerts} allergies={b.allergies} />
          <section className="grid gap-1">
            <p className="flex items-center gap-2 text-lg font-medium">
              {can("customers:view") ? <Link href={`/app/customers/${b.customer_id}`} className="hover:underline">{b.customer_name}</Link> : b.customer_name}
              <StatusPill status={b.status} />
            </p>
            {b.phone && <a href={`tel:${b.phone}`} className="text-sm hover:underline">{formatPhone(b.phone)}</a>}
            {b.email && <a href={`mailto:${b.email}`} className="text-sm hover:underline">{b.email}</a>}
          </section>
          <section className="grid gap-1 text-sm">
            <p>{formatDateTime(b.start_at, tenant.timezone)} · {formatDuration(b.duration_min)}</p>
            <p>{b.service_name} with {b.staff_name} · {formatPrice(b.price, tenant.currency, b.price_from)}</p>
            <p className="text-muted-foreground">
              {b.source === "manual" ? "Added by the salon" : "Booked online"}
              {b.series_id && " · repeats"}
              {b.arrived_at && ` · arrived ${formatTime(b.arrived_at, tenant.timezone)}`}
            </p>
            {b.customer_note && <p className="rounded-lg bg-muted p-2">Customer note: {b.customer_note}</p>}
            {(b.drink || b.sensitivities || b.preferred_staff) && (
              <p className="text-muted-foreground">
                {[b.preferred_staff && `Prefers ${b.preferred_staff}`, b.drink && `Drink: ${b.drink}`, b.sensitivities && `Sensitivities: ${b.sensitivities}`].filter(Boolean).join(" · ")}
              </p>
            )}
          </section>
          {/* 1.38: the latest formulas; the stylist on this line (or anyone who edits customers) records today's. */}
          <section className="grid gap-2">
            <h3 className="text-sm font-medium">Formulas</h3>
            <FormulaList formulas={b.formulas as Formula[]} tz={tenant.timezone} />
            {(can("customers:update") || b.staff_id === staffId) && b.status !== "cancelled" && (
              <details className="rounded-xl bg-muted/50 p-3">
                <summary className="cursor-pointer text-sm font-medium">Add a formula for this visit</summary>
                <div className="pt-3"><FormulaForm customerId={b.customer_id} fixed={{ staffId: b.staff_id, appointmentId: b.appointment_id }} /></div>
              </details>
            )}
          </section>
          {b.others && (
            <section className="grid gap-1 text-sm">
              <h3 className="font-medium">Same visit</h3>
              {b.others.map((o: { id: string; start_at: string; service: string; staff: string; status: string }) => (
                <Link key={o.id} href={`/app/calendar?date=${b.local_date}&view=day&booking=${o.id}`} scroll={false} className="flex items-center gap-2 rounded-md p-1 hover:bg-muted">
                  {formatTime(new Date(o.start_at), tenant.timezone)} · {o.service} with {o.staff} <StatusPill status={o.status} className="ml-auto" />
                </Link>
              ))}
            </section>
          )}

          {/* 1.42: checking out completes the whole visit. Without sales:view the sale is invisible (RLS), so no link to it. */}
          {b.sale_id && can("sales:view") ? (
            <Link href={`/app/pos/sales/${b.sale_id}`} className={buttonVariants({ variant: "outline" })}>View sale</Link>
          ) : !b.sale_id && can("sales:create") && b.status !== "cancelled" && b.status !== "no_show" && (
            <Link href={`/app/pos?appointment=${b.appointment_id}`} className={buttonVariants()}>Check out</Link>
          )}

          <section className="flex flex-wrap gap-2">
            {OPEN.includes(b.status) ? (
              <>
                {canStatus && next && <ActionForm action={setStatus.bind(null, b.id, next.status)} submit={next.label}><></></ActionForm>}
                {canStatus && b.status === "booked" && <ActionForm action={setStatus.bind(null, b.id, "confirmed")} submit="Confirmed" variant="outline"><></></ActionForm>}
                {canStatus && UPCOMING.includes(b.status) && <ActionForm action={setStatus.bind(null, b.id, "no_show")} submit="No-show" variant="outline"><></></ActionForm>}
                {can("bookings:cancel") && <ActionForm action={setStatus.bind(null, b.id, "cancelled")} submit="Cancel booking" variant="outline"><></></ActionForm>}
                {can("bookings:cancel") && b.series_id && UPCOMING.includes(b.status) && (
                  <ActionForm action={cancelFollowing.bind(null, b.id)} submit="Cancel this and following" variant="outline"><></></ActionForm>
                )}
              </>
            ) : (b.status === "cancelled" ? can("bookings:cancel") : canStatus) && (
              <ActionForm action={setStatus.bind(null, b.id, "confirmed")} submit="Back to confirmed"><></></ActionForm>
            )}
          </section>

          {can("bookings:update") && (
            <>
              <ActionForm action={saveNote.bind(null, b.id)} submit="Save note">
                <label className="grid gap-2 text-sm font-medium">
                  Internal note (customers never see it)
                  <Textarea name="note" rows={2} maxLength={1000} defaultValue={b.internal_note ?? ""} className="font-normal" />
                </label>
              </ActionForm>
              {UPCOMING.includes(b.status) && (
                <details className="rounded-xl bg-muted/50 p-3">
                  <summary className="cursor-pointer font-medium">Reschedule</summary>
                  <div className="pt-3">
                    <ActionForm key={`${b.local_date}${b.local_time}${b.staff_id}`} action={moveBooking.bind(null, b.id)} submit="Move booking">
                      <div className="grid grid-cols-2 gap-2">
                        <Field label="Date" name="date" type="date" defaultValue={b.local_date} required />
                        <Field label="Time" name="time" type="time" defaultValue={b.local_time} required />
                      </div>
                      <SelectField label="Staff" name="staffId" defaultValue={b.staff_id} options={staff.map((s) => ({ value: s.id, label: s.name }))} />
                      {b.series_id && (
                        <SelectField label="Apply to" name="scope" options={[{ value: "this", label: "This visit" }, { value: "following", label: "This and following visits" }]} />
                      )}
                      <label className="flex items-center gap-2 text-sm">
                        <input type="checkbox" name="override" className="size-4 accent-primary" /> Book anyway if they aren&apos;t free
                      </label>
                    </ActionForm>
                  </div>
                </details>
              )}
            </>
          )}
        </>
      )}
    </aside>
  );
}
