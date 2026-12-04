import Link from "next/link";
import { ActionForm, Field, SelectField } from "@/components/action-form";
import { buttonVariants } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { TenantContext } from "@/lib/auth/server";
import { formatPhone } from "@/lib/country";
import { withUser } from "@/lib/db";
import { formatDateTime, formatDuration, formatPrice } from "@/lib/format";
import { moveBooking, saveNote, setStatus } from "./actions";

import { OPEN, StatusPill, UPCOMING } from "./status";

export { STATUS_LABEL } from "./status";

/** Booking detail drawer (FR-37/41): plain server-rendered aside, opened by ?booking=id, closed by a link. */
export async function BookingPanel({ id, ctx, closeHref }: { id: string; ctx: TenantContext; closeHref: string }) {
  const { user, tenant, can, staffId } = ctx;
  const data = await withUser(user.id, async (c) => {
    const [{ rows: [b] }, { rows: staff }] = await Promise.all([
      c.query(
        `select b.*, a.source, a.customer_note, a.internal_note,
                to_char(b.start_at at time zone $3, 'YYYY-MM-DD') local_date, to_char(b.start_at at time zone $3, 'HH24:MI') local_time,
                v.name service_name, v.duration_min, v.price_from, s.name staff_name, c.id customer_id, c.name customer_name, c.email, c.phone
           from bookings b join appointments a on a.tenant_id = b.tenant_id and a.id = b.appointment_id
           join services v on v.tenant_id = b.tenant_id and v.id = b.service_id
           join staff s on s.tenant_id = b.tenant_id and s.id = b.staff_id
           join customers c on c.tenant_id = b.tenant_id and c.id = b.customer_id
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

  return (
    <aside className="fixed inset-y-2 right-2 z-40 grid w-[calc(100%-1rem)] max-w-md content-start gap-4 overflow-y-auto rounded-3xl bg-card p-5 shadow-2xl ring-1 ring-foreground/5">
      <div className="flex items-center justify-between">
        <h2 className="font-heading text-xl font-semibold text-primary">Booking details</h2>
        <Link href={closeHref} scroll={false} className={buttonVariants({ variant: "ghost", size: "sm" })} aria-label="Close">✕</Link>
      </div>
      {!b ? <p className="text-muted-foreground">This booking doesn&apos;t exist or isn&apos;t yours.</p> : (
        <>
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
            <p className="text-muted-foreground">{b.source === "manual" ? "Added by the salon" : "Booked online"}</p>
            {b.customer_note && <p className="rounded-lg bg-muted p-2">Customer note: {b.customer_note}</p>}
          </section>

          <section className="flex flex-wrap gap-2">
            {OPEN.includes(b.status) ? (
              <>
                {canStatus && <ActionForm action={setStatus.bind(null, b.id, "completed")} submit="Completed"><></></ActionForm>}
                {canStatus && <ActionForm action={setStatus.bind(null, b.id, "no_show")} submit="No-show"><></></ActionForm>}
                {can("bookings:cancel") && <ActionForm action={setStatus.bind(null, b.id, "cancelled")} submit="Cancel booking"><></></ActionForm>}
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
                <details className="rounded-lg border p-3">
                  <summary className="cursor-pointer font-medium">Reschedule</summary>
                  <div className="pt-3">
                    <ActionForm key={`${b.local_date}${b.local_time}${b.staff_id}`} action={moveBooking.bind(null, b.id)} submit="Move booking">
                      <div className="grid grid-cols-2 gap-2">
                        <Field label="Date" name="date" type="date" defaultValue={b.local_date} required />
                        <Field label="Time" name="time" type="time" defaultValue={b.local_time} required />
                      </div>
                      <SelectField label="Staff" name="staffId" defaultValue={b.staff_id} options={staff.map((s) => ({ value: s.id, label: s.name }))} />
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
