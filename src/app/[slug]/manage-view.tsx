import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ActionForm } from "@/components/action-form";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { addDays, getSlots, localDate } from "@/lib/availability";
import { bookingDetails, loadAvailability, pinnedLines, tokenMatches } from "@/lib/booking";
import { formatPhone } from "@/lib/country";
import { pool } from "@/lib/db";
import { formatDateTime, formatDuration, formatPrice } from "@/lib/format";
import { cancelBooking, confirmBooking, rescheduleBooking } from "./(site)/booking/[id]/actions";
import { changeCutoffMin, getPublicTenant, policyText } from "./data";
import { Calendar, longDay, monthEnd, TimeStep } from "./parts";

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
    return <p className="py-8 text-center">This link is no longer valid. Use the link in your most recent email from {t.name}.</p>;
  }

  const upcoming = b.status === "booked" || b.status === "confirmed";
  const changeable = upcoming && +b.start_at > new Date().getTime() + changeCutoffMin(t) * 60_000;
  const self = `${base}/booking/${id}?t=${encodeURIComponent(token)}`;
  const rescheduling = changeable && sp.reschedule === "1";
  // Same calendar as booking: one availability load for the shown month, days without a free time greyed out.
  // getSlots drops past days and anything inside the minimum notice; this visit's own time counts as free.
  const today = localDate(new Date(), t.timezone), last = addDays(today, t.max_advance_days);
  const pick = (d: string | undefined) => (d && d >= today && d <= last ? d : undefined);
  const date = pick(z.iso.date().safeParse(one(sp.date)).data);
  const slot = z.iso.datetime().safeParse(one(sp.slot)).data;
  const month = [one(sp.month), date?.slice(0, 7), today.slice(0, 7)].find((m) => m && /^\d{4}-\d{2}$/.test(m) && m >= today.slice(0, 7) && m <= last.slice(0, 7))!;
  const from = `${month}-01` < today ? today : `${month}-01`, to = monthEnd(month) > last ? last : monthEnd(month);
  const mine = b.lines.map((l) => l.id);
  const a = rescheduling ? await loadAvailability(pool, t, pinnedLines(b.lines), from, mine, to) : null;
  const free = new Set<string>();
  if (a) for (let d = from; d <= to; d = addDays(d, 1)) if (getSlots({ ...a.input, date: d }).length) free.add(d);
  const dayInput = a && date && (date >= from && date <= to ? { ...a.input, date } : (await loadAvailability(pool, t, pinnedLines(b.lines), date, mine))?.input);
  const slots = dayInput ? getSlots(dayInput) : [];
  const slotOk = slot && date && localDate(new Date(slot), t.timezone) === date && slots.some((s) => s.start.toISOString() === slot);
  const at = (p: Record<string, string>) => `${self}&${new URLSearchParams({ reschedule: "1", ...p })}`;
  const policy = policyText(t);

  return (
    <div className="grid gap-6">
      {sp.new === "1" && (
        <div role="status" className="rounded-lg bg-primary p-4 text-primary-foreground">
          <p className="font-heading text-2xl font-medium">You&apos;re booked</p>
          <p className="text-sm">
            We&apos;ve emailed a confirmation to <span className="font-medium">{b.customer_email}</span>. It has a{" "}
            <span className="font-medium">Cancel or reschedule</span> link: keep that email, it&apos;s how you change this booking later. No account needed.
          </p>
        </div>
      )}
      {sp.moved === "1" && <p role="status" className="rounded-lg bg-muted p-3">Your booking has a new time. We&apos;ve emailed you a new Cancel or reschedule link; the old one no longer works.</p>}

      <section className="grid gap-2 rounded-xl bg-card p-4 shadow-panel">
        <div className="flex items-center gap-2">
          <h1 className="font-heading text-2xl font-medium">{b.service_name}</h1>
          <Badge variant={upcoming ? "default" : "secondary"}>{STATUS[b.status]}</Badge>
        </div>
        <p>{formatDateTime(b.start_at, t.timezone)} · {formatDuration(b.duration_min)}</p>
        <p className="text-muted-foreground">With {b.staff_name} · {formatPrice(b.price, t.currency, b.price_from)}, pay at the salon</p>
        {t.address && <p className="text-muted-foreground">{t.address}</p>}
        {upcoming && (
          <a href={`${base}/booking/${id}/ics?t=${encodeURIComponent(token)}`} className={buttonVariants({ variant: "outline", className: "justify-self-start" })}>Add to calendar</a>
        )}
      </section>

      {b.status === "booked" && +b.start_at > new Date().getTime() && (
        <section className="grid gap-2 rounded-xl bg-primary/5 p-4 ring-1 ring-primary/15">
          <p className="text-sm">Please let {t.name} know you&apos;re coming.</p>
          <ActionForm action={confirmBooking.bind(null, slug, base, id, token)} submit="Confirm I'm coming"><></></ActionForm>
        </section>
      )}

      {b.status === "cancelled" && <Link href={base} className={buttonVariants({ className: "justify-self-start" })}>Book again</Link>}

      {upcoming && !changeable && (
        <p className="text-sm text-muted-foreground">
          It&apos;s too close to your appointment to change it online.{t.phone && <> Call <a className="underline" href={`tel:${t.phone}`}>{formatPhone(t.phone)}</a>.</>}
        </p>
      )}
      {upcoming && policy && <p className="text-sm text-muted-foreground">{policy}</p>}

      {changeable && !rescheduling && (
        <div className="flex flex-wrap gap-2">
          <Link href={`${self}&reschedule=1`} className={buttonVariants()}>Reschedule</Link>
          <ActionForm action={cancelBooking.bind(null, slug, base, id, token)} submit="Cancel booking"><></></ActionForm>
          {b.customer_email && sp.new !== "1" && (
            <p className="basis-full text-sm text-muted-foreground">
              To get back here later, use the <span className="font-medium text-foreground">Cancel or reschedule</span> link in
              the email we sent to {b.customer_email}. No account needed.
            </p>
          )}
        </div>
      )}

      {rescheduling && (
        <section className="grid gap-3">
          <h2 className="font-heading text-lg font-medium">Pick a new time with {b.staff_name}</h2>
          {!date ? <>
            <Calendar month={month} today={today} last={last} free={free} selected={date}
              monthHref={(m) => at({ month: m })} dayHref={(d) => at({ date: d })} />
            <p className="text-sm text-muted-foreground">
              {free.size ? <>Days in bold have free times. The first is {longDay([...free][0])}. </> : <>No free times this month. Try the next one. </>}
              Times are in {t.timezone.replaceAll("_", " ")}.
            </p>
          </> : (
            <TimeStep date={date} slots={slots} tz={t.timezone} selected={slotOk ? slot : undefined}
              prev={[...free].filter((d) => d < date).at(-1)} next={[...free].find((d) => d > date)}
              dayHref={(d) => at({ date: d })} slotHref={(s) => at({ date, slot: s })} calendar={at({ month: date.slice(0, 7) })} />
          )}
          {slotOk && (
            <ActionForm action={rescheduleBooking.bind(null, slug, base, id, token, slot)} submit={`Move to ${formatDateTime(new Date(slot), t.timezone)}`}><></></ActionForm>
          )}
          <Link href={self} className="text-sm text-muted-foreground underline">Keep my current time</Link>
        </section>
      )}
    </div>
  );
}
