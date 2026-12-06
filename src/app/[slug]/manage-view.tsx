import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ActionForm } from "@/components/action-form";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { getSlots, localDate } from "@/lib/availability";
import { bookingDetails, loadAvailability, pinnedLines, tokenMatches } from "@/lib/booking";
import { formatPhone } from "@/lib/country";
import { pool } from "@/lib/db";
import { formatDateTime, formatDuration, formatPrice } from "@/lib/format";
import { cancelBooking, confirmBooking, rescheduleBooking } from "./(site)/booking/[id]/actions";
import { changeCutoffMin, getPublicTenant, policyText } from "./data";
import { DatePicker, SlotList } from "./parts";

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
  const date = z.iso.date().safeParse(one(sp.date)).data;
  const slot = z.iso.datetime().safeParse(one(sp.slot)).data;
  const rescheduling = changeable && sp.reschedule === "1";
  const a = rescheduling && date ? await loadAvailability(pool, t, pinnedLines(b.lines), date, b.lines.map((l) => l.id)) : null;
  const slots = a ? getSlots(a.input) : [];
  const slotOk = slot && date && localDate(new Date(slot), t.timezone) === date && slots.some((s) => s.start.toISOString() === slot);
  const policy = policyText(t);

  return (
    <div className="grid gap-6">
      {sp.new === "1" && (
        <div role="status" className="rounded-lg bg-primary p-4 text-primary-foreground">
          <p className="font-heading text-2xl font-medium">You&apos;re booked</p>
          <p className="text-sm">We&apos;ve emailed a confirmation to {b.customer_email}. Keep it: its link lets you cancel or reschedule.</p>
        </div>
      )}
      {sp.moved === "1" && <p role="status" className="rounded-lg bg-muted p-3">Your booking has a new time. We&apos;ve emailed you a new link.</p>}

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
        </div>
      )}

      {rescheduling && (
        <section className="grid gap-3">
          <h2 className="font-heading text-lg font-medium">Pick a new time with {b.staff_name}</h2>
          <DatePicker t={t} selected={date} href={(d) => `${self}&reschedule=1&date=${d}`} hidden={[["t", token], ["reschedule", "1"]]} />
          {date && <SlotList slots={slots} tz={t.timezone} selected={slotOk ? slot : undefined} href={(s) => `${self}&reschedule=1&date=${date}&slot=${s}`} />}
          {slotOk && (
            <ActionForm action={rescheduleBooking.bind(null, slug, base, id, token, slot)} submit={`Move to ${formatDateTime(new Date(slot), t.timezone)}`}><></></ActionForm>
          )}
          <Link href={self} className="text-sm text-muted-foreground underline">Keep my current time</Link>
        </section>
      )}
    </div>
  );
}
