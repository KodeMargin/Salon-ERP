import { Calendar, CalendarPlus, CheckCircle2, Clock, MapPin, Phone, ShieldCheck, User } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ActionForm } from "@/components/action-form";
import { FormDialog } from "@/components/form-dialog";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { addDays, getSlots, localDate } from "@/lib/availability";
import { bookingDetails, loadAvailability, pinnedLines, tokenMatches } from "@/lib/booking";
import { formatPhone } from "@/lib/country";
import { pool } from "@/lib/db";
import { formatDateTime, formatDuration, formatPrice } from "@/lib/format";
import { cn } from "@/lib/utils";
import { cancelBooking, confirmBooking, rescheduleBooking } from "./(site)/booking/[id]/actions";
import { changeCutoffMin, getPublicTenant, policyText } from "./data";
import { Calendar as MonthCalendar, card, longDay, monthEnd, TimeStep } from "./parts";

type SP = Record<string, string | string[] | undefined>;
const one = (v: SP[string]) => (typeof v === "string" ? v : undefined);
const STATUS: Record<string, string> = {
  booked: "Booked", confirmed: "Confirmed", arrived: "Checked in", in_service: "In progress", completed: "Completed", no_show: "Missed", cancelled: "Cancelled",
};

/** The customer's manage link: the visit, add to calendar, cancel or reschedule until the cut-off (1.28). */
export async function ManageView({ slug, base, id, sp }: { slug: string; base: string; id: string; sp: SP }) {
  const t = await getPublicTenant(slug);
  if (!t) notFound();
  const token = one(sp.t) ?? "";
  const b = z.uuid().safeParse(id).success ? await bookingDetails(pool, t.id, id) : undefined;
  if (!b || !tokenMatches(token, b.manage_token_hash)) {
    return (
      <div className={cn(card, "grid gap-2 p-8 text-center")}>
        <h1 className="font-heading text-xl font-medium">This link is no longer valid</h1>
        <p className="text-sm text-muted-foreground">Use the link in your most recent email from {t.name}.</p>
      </div>
    );
  }

  const upcoming = b.status === "booked" || b.status === "confirmed";
  const changeable = upcoming && +b.start_at > new Date().getTime() + changeCutoffMin(t) * 60_000;
  const self = `${base}/booking/${id}?t=${encodeURIComponent(token)}`;
  const rescheduling = changeable && sp.reschedule === "1";
  const anyStaff = sp.any === "1";
  // Same calendar as booking: one availability load for the shown month, days without a free time greyed out.
  // getSlots drops past days and anything inside the minimum notice; this visit's own time counts as free.
  const today = localDate(new Date(), t.timezone), last = addDays(today, t.max_advance_days);
  const pick = (d: string | undefined) => (d && d >= today && d <= last ? d : undefined);
  const date = pick(z.iso.date().safeParse(one(sp.date)).data);
  const slot = z.iso.datetime().safeParse(one(sp.slot)).data;
  const month = [one(sp.month), date?.slice(0, 7), today.slice(0, 7)].find((m) => m && /^\d{4}-\d{2}$/.test(m) && m >= today.slice(0, 7) && m <= last.slice(0, 7))!;
  const from = `${month}-01` < today ? today : `${month}-01`, to = monthEnd(month) > last ? last : monthEnd(month);
  const mine = b.lines.map((l) => l.id);
  const reqLines = anyStaff ? b.lines.map((l) => ({ serviceId: l.service_id, staffId: null })) : pinnedLines(b.lines);
  const a = rescheduling ? await loadAvailability(pool, t, reqLines, from, mine, to) : null;
  const free = new Set<string>();
  if (a) for (let d = from; d <= to; d = addDays(d, 1)) if (getSlots({ ...a.input, date: d }).length) free.add(d);
  const dayInput = a && date && (date >= from && date <= to ? { ...a.input, date } : (await loadAvailability(pool, t, reqLines, date, mine))?.input);
  const slots = dayInput ? getSlots(dayInput) : [];
  const slotOk = slot && date && localDate(new Date(slot), t.timezone) === date && slots.some((s) => s.start.toISOString() === slot);
  const at = (p: Record<string, string>) => `${self}&${new URLSearchParams({ reschedule: "1", ...(anyStaff ? { any: "1" } : {}), ...p })}`;
  const policy = policyText(t);

  return (
    <div className="grid gap-6">
      {sp.new === "1" && (
        <div role="status" className="grid gap-2 rounded-2xl bg-primary p-5 text-primary-foreground shadow-panel sm:p-6">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 aria-hidden className="size-6 shrink-0" />
            <p className="font-heading text-2xl font-medium">You&apos;re booked</p>
          </div>
          <p className="text-sm leading-relaxed text-primary-foreground/90">
            We&apos;ve emailed a confirmation to <span className="font-semibold text-primary-foreground">{b.customer_email}</span>. It includes a{" "}
            <span className="font-semibold text-primary-foreground">Cancel or reschedule</span> link - keep that email if you need to change this booking later.
          </p>
        </div>
      )}
      {sp.moved === "1" && (
        <p role="status" className="flex items-start gap-2.5 rounded-2xl border border-primary/20 bg-primary/[0.06] p-4 text-sm text-foreground">
          <CheckCircle2 aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
          <span>Your booking has a new time. We&apos;ve emailed you an updated Cancel or reschedule link; the old one no longer works.</span>
        </p>
      )}

      <section className={cn(card, "grid gap-4 p-5 sm:p-6")}>
        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border/70 pb-4">
          <h1 className="font-heading text-2xl font-semibold tracking-tight">{b.service_name}</h1>
          <Badge variant={upcoming ? "default" : "secondary"}>{STATUS[b.status]}</Badge>
        </div>
        <dl className="grid gap-2.5 text-sm">
          <div className="flex items-start gap-2.5">
            <Calendar aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
            <dd className="font-medium text-foreground">{formatDateTime(b.start_at, t.timezone)}</dd>
          </div>
          <div className="flex items-start gap-2.5 text-muted-foreground">
            <Clock aria-hidden className="mt-0.5 size-4 shrink-0" />
            <dd>{formatDuration(b.duration_min)} · {formatPrice(b.price, t.currency, b.price_from)}, pay at the salon</dd>
          </div>
          <div className="flex items-start gap-2.5 text-muted-foreground">
            <User aria-hidden className="mt-0.5 size-4 shrink-0" />
            <dd>With {b.staff_name}</dd>
          </div>
          {t.address && (
            <div className="flex items-start gap-2.5 text-muted-foreground">
              <MapPin aria-hidden className="mt-0.5 size-4 shrink-0" />
              <dd className="whitespace-pre-line">{t.address}</dd>
            </div>
          )}
        </dl>
        {upcoming && (
          <div className="pt-1">
            <a href={`${base}/booking/${id}/ics?t=${encodeURIComponent(token)}`} className={cn(buttonVariants({ variant: "outline" }), "gap-2")}>
              <CalendarPlus aria-hidden className="size-4" />
              <span>Add to calendar</span>
            </a>
          </div>
        )}
      </section>

      {b.status === "booked" && +b.start_at > new Date().getTime() && (
        <section className="grid gap-3 rounded-2xl border border-primary/20 bg-primary/[0.05] p-5">
          <p className="text-sm font-medium text-foreground">Please let {t.name} know you&apos;re coming.</p>
          <ActionForm action={confirmBooking.bind(null, slug, base, id, token)} submit="Confirm I'm coming"><></></ActionForm>
        </section>
      )}

      {b.status === "cancelled" && <Link href={base} className={buttonVariants({ className: "justify-self-start" })}>Book again</Link>}

      {upcoming && !changeable && (
        <p className="flex items-start gap-2 rounded-xl border border-border/70 bg-muted/40 p-4 text-sm text-muted-foreground">
          <Phone aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span>
            It&apos;s too close to your appointment to change it online.{t.phone && <> Call <a className="font-medium text-foreground underline underline-offset-4" href={`tel:${t.phone}`}>{formatPhone(t.phone)}</a>.</>}
          </span>
        </p>
      )}
      {upcoming && policy && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-amber-300/80 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-800/60 dark:bg-amber-950/35 dark:text-amber-100">
          <ShieldCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-400" />
          <div className="grid gap-0.5">
            <span className="font-semibold">Cancellation policy</span>
            <span className="leading-relaxed opacity-90">{policy}</span>
          </div>
        </div>
      )}

      {changeable && !rescheduling && (
        <div className="grid gap-3 border-t border-border/70 pt-4">
          <div className="flex flex-wrap gap-2.5">
            <Link href={`${self}&reschedule=1`} className={buttonVariants()}>Reschedule</Link>
            <FormDialog label="Cancel booking" title="Cancel this booking?" variant="outline"
              description={`This cancels your ${b.service_name} appointment on ${formatDateTime(b.start_at, t.timezone)}.`}>
              <ActionForm action={cancelBooking.bind(null, slug, base, id, token)} submit="Yes, cancel booking" allowUnchanged><></></ActionForm>
            </FormDialog>
          </div>
          {b.customer_email && sp.new !== "1" && (
            <p className="text-xs leading-relaxed text-muted-foreground">
              To return here later, use the <span className="font-medium text-foreground">Cancel or reschedule</span> link in
              the email we sent to {b.customer_email}. No account needed.
            </p>
          )}
        </div>
      )}

      {rescheduling && (
        <section className="grid gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-heading text-xl font-medium">
              {anyStaff ? "Pick a new time (any available stylist)" : `Pick a new time with ${b.staff_name}`}
            </h2>
            <Link
              href={anyStaff ? `${self}&reschedule=1` : `${self}&reschedule=1&any=1`}
              className="text-xs font-medium text-primary underline underline-offset-4"
            >
              {anyStaff ? `Only with ${b.staff_name}` : "Show any available stylist"}
            </Link>
          </div>
          {!date ? <>
            <MonthCalendar month={month} today={today} last={last} free={free} selected={date}
              monthHref={(m) => at({ month: m })} dayHref={(d) => at({ date: d })} />
            <p className="text-sm text-muted-foreground">
              {free.size ? <>Earliest available: <span className="font-medium text-foreground">{longDay([...free][0])}</span>. </> : <>No free times this month. Try the next one. </>}
              Times are in {t.timezone.replaceAll("_", " ")}.
            </p>
          </> : (
            <TimeStep date={date} slots={slots} tz={t.timezone} selected={slotOk ? slot : undefined}
              prev={[...free].filter((d) => d < date).at(-1)} next={[...free].find((d) => d > date)}
              dayHref={(d) => at({ date: d })} slotHref={(s) => at({ date, slot: s })} calendar={at({ month: date.slice(0, 7) })} />
          )}
          {slotOk && (
            <ActionForm action={rescheduleBooking.bind(null, slug, base, id, token, slot, anyStaff)} submit={`Move to ${formatDateTime(new Date(slot), t.timezone)}`} allowUnchanged><></></ActionForm>
          )}
          <Link href={self} className="w-fit text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground">Keep my current time</Link>
        </section>
      )}
    </div>
  );
}
