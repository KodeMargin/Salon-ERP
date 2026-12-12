import { MessageCircle } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { ActionForm, Field, SelectField } from "@/components/action-form";
import { FormDialog } from "@/components/form-dialog";
import { buttonVariants } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { TenantContext } from "@/lib/auth/server";
import { formatPhone } from "@/lib/country";
import { withUser } from "@/lib/db";
import { formatDateTime, formatDuration, formatPrice, formatTime } from "@/lib/format";
import { bookingWhatsAppUrl } from "@/lib/whatsapp";
import { FORMULA_COLUMNS, FormulaForm, FormulaList, type Formula } from "../customers/formulas";
import { cancelFollowing, moveBooking, saveNote, setStatus } from "./actions";

import { Alerts, NEXT_STATUS, OPEN, STATUS_LABEL, StatusPill, UPCOMING } from "./status";

export { STATUS_LABEL } from "./status";

/** Booking detail (FR-37/41, 1.26, 1.27), server-rendered: in BookingModal over a page, or on /app/bookings/[id]. */
export async function BookingDetail({ id, ctx }: { id: string; ctx: TenantContext }) {
  const { user, tenant, can, hasFeature, staffId } = ctx;
  const data = await withUser(user.id, async (c) => {
    const { rows: [b] } = await c.query(
      `select b.*, a.source, a.customer_note, a.internal_note, a.arrived_at, a.series_id,
              to_char(b.start_at at time zone $3, 'YYYY-MM-DD') local_date, to_char(b.start_at at time zone $3, 'HH24:MI') local_time,
              (b.start_at at time zone $3)::date < (now() at time zone $3)::date expired,
              extract(epoch from b.end_at - b.start_at)::int / 60 duration_min,
              v.name service_name, v.price_from, s.name staff_name, c.id customer_id, c.name customer_name, c.email, c.phone, c.alerts,
              t.address salon_address, t.cancel_window_hours, t.late_cancel_fee, t.no_show_fee,
              (t.cancel_window_hours is not null and b.start_at < now() + make_interval(hours => t.cancel_window_hours)) late_cancel,
              coalesce((select sum(sale_owed(x)) from sales x where x.tenant_id = b.tenant_id and x.customer_id = b.customer_id and x.status in ('paid','part_paid')), 0) customer_owed,
              unseal(c.allergies) allergies, c.drink, unseal(c.sensitivities) sensitivities, ps.name preferred_staff,
              (select coalesce(json_agg(f order by f.created_at desc), '[]') from (
                 select ${FORMULA_COLUMNS} from client_formulas f left join staff fs on fs.id = f.staff_id
                  where f.tenant_id = b.tenant_id and f.customer_id = b.customer_id order by f.created_at desc limit 3) f) formulas,
              (select x.id from sales x where x.tenant_id = b.tenant_id and x.appointment_id = b.appointment_id and x.status <> 'void') sale_id,
              (select json_agg(json_build_object('id', x.id, 'start_at', x.start_at, 'service', xv.name, 'staff', xs.name, 'status', x.status) order by x.start_at)
                 from bookings x join services xv on xv.id = x.service_id join staff xs on xs.id = x.staff_id
                where x.tenant_id = b.tenant_id and x.appointment_id = b.appointment_id and x.id <> b.id) others,
              coalesce((select json_agg(json_build_object('id', st.id, 'name', st.name) order by st.sort_order, st.name)
                          from staff st where st.tenant_id = b.tenant_id and st.is_active), '[]') active_staff
         from bookings b join appointments a on a.tenant_id = b.tenant_id and a.id = b.appointment_id
         join tenants t on t.id = b.tenant_id
         join services v on v.tenant_id = b.tenant_id and v.id = b.service_id
         join staff s on s.tenant_id = b.tenant_id and s.id = b.staff_id
         join customers c on c.tenant_id = b.tenant_id and c.id = b.customer_id
         left join staff ps on ps.tenant_id = c.tenant_id and ps.id = c.preferred_staff_id
        where b.tenant_id = $1 and b.id = $2`,
      [tenant.id, id, tenant.timezone],
    );
    return { b, staff: (b?.active_staff ?? []) as { id: string; name: string }[] };
  });
  const { b, staff } = data;
  // Mirrors setStatus(): any booking with bookings:update, your own with my-bookings:update.
  const canStatus = can("bookings:update") || (can("my-bookings:update") && b?.staff_id === staffId);
  const next = b && NEXT_STATUS[b.status];
  const policyOn = Boolean(b && hasFeature("cancellation_policy") && hasFeature("pos") && can("sales:create") && !b.sale_id);
  const lateFee = policyOn && b?.late_cancel && Number(b?.late_cancel_fee) > 0 ? Number(b.late_cancel_fee) : 0;
  const noShowFee = policyOn && Number(b?.no_show_fee) > 0 ? Number(b.no_show_fee) : 0;
  const customerOwed = b && hasFeature("pos") ? Number(b.customer_owed ?? 0) : 0;

  const step = b ? (b.status === "booked" ? 0 : STEPS.indexOf(b.status)) : -1;
  const canCancel = can("bookings:cancel");
  const expired = Boolean(b?.expired);
  const expiredUpcoming = Boolean(b && expired && UPCOMING.includes(b.status));
  const waDetails = b ? {
    customerName: b.customer_name,
    salonName: tenant.name,
    salonAddress: b.salon_address,
    serviceName: b.service_name,
    staffName: b.staff_name,
    when: formatDateTime(b.start_at, tenant.timezone),
    duration: formatDuration(b.duration_min),
    price: formatPrice(b.price, tenant.currency, b.price_from),
  } : null;
  const waConfirmUrl = b && waDetails && UPCOMING.includes(b.status) && !expired
    ? bookingWhatsAppUrl(b.phone, "confirmation", waDetails) : null;
  const waReminderUrl = b && waDetails && UPCOMING.includes(b.status) && !expired
    ? bookingWhatsAppUrl(b.phone, "reminder", waDetails) : null;
  const waCancelledUrl = b && waDetails && b.status === "cancelled" && !expired
    ? bookingWhatsAppUrl(b.phone, "cancelled", waDetails) : null;

  return (
    <>
      {!b ? <p className="text-muted-foreground">This booking doesn&apos;t exist or isn&apos;t yours.</p> : (
        <>
          <Alerts alerts={b.alerts} allergies={b.allergies} />
          {customerOwed > 0 && (
            <p role="status" className="rounded-xl border border-amber-300/80 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-950 dark:border-amber-800/60 dark:bg-amber-950/35 dark:text-amber-100">
              <strong className="font-semibold">Outstanding balance: {formatPrice(customerOwed, tenant.currency)}</strong> — collect at this appointment.{" "}
              {can("customers:view") && <Link href={`/app/customers/${b.customer_id}`} className="font-medium underline">View balance</Link>}
            </p>
          )}

          {/* Who and when */}
          <section className="grid gap-3 rounded-xl bg-muted/50 p-4">
            <div className="grid gap-0.5">
              <p className="flex flex-wrap items-center gap-2 text-lg font-medium">
                {can("customers:view") ? <Link href={`/app/customers/${b.customer_id}`} className="hover:underline">{b.customer_name}</Link> : b.customer_name}
                <StatusPill status={b.status} />
              </p>
              <p className="flex flex-wrap gap-x-3 text-sm text-muted-foreground">
                {b.phone && <a href={`tel:${b.phone}`} className="hover:underline">{formatPhone(b.phone)}</a>}
                {b.email && <a href={`mailto:${b.email}`} className="hover:underline">{b.email}</a>}
              </p>
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              <dt className="text-muted-foreground">When</dt><dd>{formatDateTime(b.start_at, tenant.timezone)} · {formatDuration(b.duration_min)}</dd>
              <dt className="text-muted-foreground">Service</dt><dd>{b.service_name} with {b.staff_name}</dd>
              <dt className="text-muted-foreground">Price</dt><dd>{formatPrice(b.price, tenant.currency, b.price_from)}</dd>
              <dt className="text-muted-foreground">Booked</dt>
              <dd>
                {b.source === "manual" ? "By the salon" : "Online by the customer"}
                {b.series_id && " · repeats"}
                {b.arrived_at && ` · arrived ${formatTime(b.arrived_at, tenant.timezone)}`}
              </dd>
            </dl>
            {b.customer_note && <p className="rounded-lg bg-card p-2 text-sm">Customer&apos;s note: {b.customer_note}</p>}
            {(b.drink || b.sensitivities || b.preferred_staff) && (
              <p className="text-sm text-muted-foreground">
                {[b.preferred_staff && `Prefers ${b.preferred_staff}`, b.drink && `Drink: ${b.drink}`, b.sensitivities && `Sensitivities: ${b.sensitivities}`].filter(Boolean).join(" · ")}
              </p>
            )}
            {(waConfirmUrl || waReminderUrl || waCancelledUrl) ? (
              <div className="flex flex-wrap gap-2 border-t border-border/60 pt-3">
                {waConfirmUrl && (
                  <a href={waConfirmUrl} target="_blank" rel="noopener noreferrer"
                    className={buttonVariants({ variant: "outline", size: "sm", className: "gap-1.5" })}>
                    <MessageCircle aria-hidden className="size-3.5 text-emerald-600" />
                    <span>WhatsApp confirmation</span>
                  </a>
                )}
                {waReminderUrl && (
                  <a href={waReminderUrl} target="_blank" rel="noopener noreferrer"
                    className={buttonVariants({ variant: "outline", size: "sm", className: "gap-1.5" })}>
                    <MessageCircle aria-hidden className="size-3.5 text-emerald-600" />
                    <span>WhatsApp reminder</span>
                  </a>
                )}
                {waCancelledUrl && (
                  <a href={waCancelledUrl} target="_blank" rel="noopener noreferrer"
                    className={buttonVariants({ variant: "outline", size: "sm", className: "gap-1.5" })}>
                    <MessageCircle aria-hidden className="size-3.5 text-emerald-600" />
                    <span>WhatsApp cancellation</span>
                  </a>
                )}
              </div>
            ) : !expired && (UPCOMING.includes(b.status) || b.status === "cancelled") && (
              <p className="flex items-center gap-1.5 border-t border-border/60 pt-3 text-xs text-muted-foreground">
                <MessageCircle aria-hidden className="size-3.5 shrink-0" />
                <span>
                  {can("customers:view") ? (
                    <><Link href={`/app/customers/${b.customer_id}`} className="underline hover:text-foreground">Add a phone number</Link> to send WhatsApp messages.</>
                  ) : "Add a phone number on this customer's profile to send WhatsApp messages."}
                </span>
              </p>
            )}
          </section>

          {/* 1.26: where the visit is, and the one next step */}
          {step >= 0 && (
            <section className="grid gap-3">
              <h3 className="text-sm font-medium">Visit progress</h3>
              <ol className="grid grid-cols-4 gap-1.5 text-xs">
                {STEPS.map((s, i) => (
                  <li key={s} className="grid gap-1" aria-current={i === step ? "step" : undefined}>
                    <span className={`h-1.5 rounded-full ${i <= step ? "bg-primary" : "bg-muted"}`} />
                    <span className={i === step ? "font-medium" : "text-muted-foreground"}>{STATUS_LABEL[i === 0 ? (b.status === "booked" ? "booked" : "confirmed") : s]}</span>
                  </li>
                ))}
              </ol>
              {canStatus && next && STEP_COPY[b.status] && !expiredUpcoming && (
                <ActionRow title={STEP_COPY[b.status].title}>
                  <ActionForm action={setStatus.bind(null, b.id, next.status)} submit={STEP_COPY[b.status].button}><></></ActionForm>
                </ActionRow>
              )}
              {expiredUpcoming && (
                <p role="note" className="rounded-lg bg-muted/60 px-3 py-2 text-sm text-muted-foreground">
                  This booking is past its date and will be automatically cancelled. It can&apos;t be proceeded.
                </p>
              )}
            </section>
          )}
          {expired && b.status === "cancelled" && (
            <p role="note" className="rounded-lg bg-muted/60 px-3 py-2 text-sm text-muted-foreground">
              This booking is past its date and can&apos;t be reopened.
            </p>
          )}

          {/* 1.42: checking out completes the whole visit. Without sales:view or POS feature, hide the link. */}
          {hasFeature("pos") && b.sale_id && can("sales:view") ? (
            <ActionRow title="Paid">
              <Link href={`/app/pos/sales/${b.sale_id}`} className={buttonVariants({ variant: "outline", className: "w-full" })}>View sale</Link>
            </ActionRow>
          ) : hasFeature("pos") && !b.sale_id && can("sales:create") && b.status !== "cancelled" && b.status !== "no_show" && !expiredUpcoming && (
            <ActionRow title="Payment">
              <Link href={`/app/pos?appointment=${b.appointment_id}`} className={buttonVariants({ className: "w-full" })}>Check out</Link>
            </ActionRow>
          )}

          {/* Everything else that changes the status, each saying what it does. */}
          {(OPEN.includes(b.status) ? (canStatus && UPCOMING.includes(b.status)) || canCancel : !expired && (b.status === "cancelled" ? canCancel : canStatus)) && (
            <section className="grid gap-2">
              <h3 className="text-sm font-medium">Other actions</h3>
              {OPEN.includes(b.status) ? <>
                {canStatus && b.status === "booked" && !expired && (
                  <ActionRow title="Confirmation">
                    <ActionForm action={setStatus.bind(null, b.id, "confirmed")} submit="Mark confirmed" variant="outline"><></></ActionForm>
                  </ActionRow>
                )}
                {canStatus && UPCOMING.includes(b.status) && (
                  <ActionRow title="No-show">
                    {noShowFee > 0 ? (
                      <FormDialog label="Mark no-show" variant="outline" className="w-full" title="Mark as no-show?"
                        description={`${b.service_name} on ${formatDateTime(b.start_at, tenant.timezone)}.`}>
                        <ActionForm action={setStatus.bind(null, b.id, "no_show")} submit="Confirm no-show" allowUnchanged>
                          <label className="flex items-start gap-2 rounded-xl border border-amber-300/80 bg-amber-50 p-3 text-sm text-amber-950">
                            <input type="checkbox" name="chargeFee" defaultChecked className="mt-0.5 size-4 accent-primary" />
                            <span>Add no-show fee (<strong>{formatPrice(noShowFee, tenant.currency)}</strong>) to customer&apos;s outstanding balance</span>
                          </label>
                        </ActionForm>
                      </FormDialog>
                    ) : (
                      <ActionForm action={setStatus.bind(null, b.id, "no_show")} submit="Mark no-show" variant="outline"><></></ActionForm>
                    )}
                  </ActionRow>
                )}
                {canCancel && (
                  <ActionRow title="Cancel booking">
                    <FormDialog label="Cancel booking" variant="outline" className="w-full text-destructive" title="Cancel this booking?"
                      description={`${b.service_name} on ${formatDateTime(b.start_at, tenant.timezone)}.`}>
                      <div className="grid gap-3">
                        <ActionForm action={setStatus.bind(null, b.id, "cancelled")} submit="Yes, cancel this booking" variant="destructive" allowUnchanged>
                          {lateFee > 0 ? (
                            <label className="flex items-start gap-2 rounded-xl border border-amber-300/80 bg-amber-50 p-3 text-sm text-amber-950">
                              <input type="checkbox" name="chargeFee" defaultChecked className="mt-0.5 size-4 accent-primary" />
                              <span>
                                <strong>Late cancellation</strong> (inside {b.cancel_window_hours}h window). Add{" "}
                                <strong>{formatPrice(lateFee, tenant.currency)}</strong> fee to customer&apos;s outstanding balance
                              </span>
                            </label>
                          ) : <></>}
                        </ActionForm>
                        {b.series_id && UPCOMING.includes(b.status) && (
                          <ActionForm action={cancelFollowing.bind(null, b.id)} submit="Cancel this and all later repeats" variant="outline"><></></ActionForm>
                        )}
                      </div>
                    </FormDialog>
                  </ActionRow>
                )}
              </> : (
                <ActionRow title="Reopen booking">
                  <ActionForm action={setStatus.bind(null, b.id, "confirmed")} submit="Back to confirmed" variant="outline"><></></ActionForm>
                </ActionRow>
              )}
            </section>
          )}

          {b.others && (
            <section className="grid gap-1 text-sm">
              <h3 className="font-medium">Also in this visit</h3>
              {b.others.map((o: { id: string; start_at: string; service: string; staff: string; status: string }) => (
                <Link key={o.id} href={`/app/bookings/${o.id}`} replace scroll={false} className="flex items-center gap-2 rounded-md p-1 hover:bg-muted">
                  {formatTime(new Date(o.start_at), tenant.timezone)} · {o.service} with {o.staff} <StatusPill status={o.status} className="ml-auto" />
                </Link>
              ))}
            </section>
          )}

          {/* Less frequent tools, folded away with a line on what each is for. */}
          <div className="grid gap-2">
            {can("bookings:update") && UPCOMING.includes(b.status) && !expired && (
              <Fold title="Reschedule">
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
                    <input type="checkbox" name="override" className="size-4 accent-primary" /> Book anyway if staff isn&apos;t free
                  </label>
                </ActionForm>
              </Fold>
            )}
            {can("bookings:update") && (
              <Fold title="Internal note" hint={b.internal_note ?? undefined} open={!!b.internal_note}>
                <ActionForm action={saveNote.bind(null, b.id)} submit="Save note">
                  <Textarea name="note" rows={2} maxLength={1000} defaultValue={b.internal_note ?? ""} placeholder="Team note (hidden from customer)" aria-label="Internal note" />
                </ActionForm>
              </Fold>
            )}
            {/* 1.38: the latest formulas; the stylist on this line (or anyone who edits customers) records today's. */}
            {hasFeature("customer_formulas") && (
              <Fold title="Colour formulas" hint={b.formulas.length ? `${b.formulas.length} saved` : undefined}>
                <div className="grid gap-3">
                  <FormulaList formulas={b.formulas as Formula[]} tz={tenant.timezone} />
                  {(can("customers:update") || b.staff_id === staffId) && b.status !== "cancelled" && (
                    <FormulaForm customerId={b.customer_id} fixed={{ staffId: b.staff_id, appointmentId: b.appointment_id }} />
                  )}
                </div>
              </Fold>
            )}
          </div>
        </>
      )}
    </>
  );
}

/** A visit's steps at the desk; "booked" (not confirmed yet) shares the first. */
const STEPS = ["confirmed", "arrived", "in_service", "completed"];

/** The next-step row per status: what's being asked, what the button records. */
const STEP_COPY: Record<string, { title: string; button: string }> = {
  booked: { title: "Check in", button: "Mark arrived" },
  confirmed: { title: "Check in", button: "Mark arrived" },
  arrived: { title: "Service", button: "Start service" },
  in_service: { title: "Finish", button: "Mark completed" },
};

/** Title and optional line on the left, the button on the right (a fixed column: ActionForm has no width of its own). */
function ActionRow({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <div className="grid gap-2 rounded-xl border p-3 sm:grid-cols-[1fr_10.5rem] sm:items-center sm:gap-4">
      <div className="grid gap-0.5">
        <p className="text-sm font-medium">{title}</p>
        {description && <p className="text-xs text-muted-foreground">{description}</p>}
      </div>
      {children}
    </div>
  );
}

function Fold({ title, hint, open, children }: { title: string; hint?: string; open?: boolean; children: ReactNode }) {
  return (
    <details open={open} className="group rounded-xl bg-muted/50 p-3">
      <summary className="grid cursor-pointer list-none grid-cols-[1fr_auto] items-center gap-x-3">
        <span className="text-sm font-medium">{title}</span>
        <span aria-hidden className="text-muted-foreground transition-transform group-open:rotate-90">›</span>
        {hint && <span className="col-span-full truncate text-xs text-muted-foreground">{hint}</span>}
      </summary>
      <div className="pt-3">{children}</div>
    </details>
  );
}
