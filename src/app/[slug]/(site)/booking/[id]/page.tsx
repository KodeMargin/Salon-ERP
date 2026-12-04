import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ActionForm } from "@/components/action-form";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { getSlots, localDate } from "@/lib/availability";
import { bookingDetails, loadAvailability, tokenMatches } from "@/lib/booking";
import { formatPhone } from "@/lib/country";
import { pool } from "@/lib/db";
import { formatDateTime, formatDuration, formatPrice } from "@/lib/format";
import { getPublicTenant } from "../../data";
import { DatePicker, SlotList } from "../../parts";
import { cancelBooking, rescheduleBooking } from "./actions";

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);
const STATUS: Record<string, string> = {
  booked: "Booked", confirmed: "Confirmed", arrived: "Checked in", in_service: "In progress", completed: "Completed", no_show: "Missed", cancelled: "Cancelled",
};

export default async function ManageBookingPage({ params, searchParams }: PageProps<"/[slug]/booking/[id]">) {
  const { slug, id } = await params;
  const sp = await searchParams;
  const t = await getPublicTenant(slug);
  if (!t) notFound();
  const token = one(sp.t) ?? "";
  const b = z.uuid().safeParse(id).success ? await bookingDetails(pool, t.id, id) : undefined;
  if (!b || !tokenMatches(token, b.manage_token_hash)) {
    return <p className="py-8 text-center">This link is no longer valid. Use the link in your most recent email from {t.name}.</p>;
  }

  const upcoming = b.status === "booked" || b.status === "confirmed";
  const changeable = upcoming && +b.start_at > new Date().getTime() + t.min_notice_min * 60_000;
  const base = `/${slug}/booking/${id}?t=${encodeURIComponent(token)}`;
  const date = z.iso.date().safeParse(one(sp.date)).data;
  const slot = z.iso.datetime().safeParse(one(sp.slot)).data;
  const rescheduling = changeable && sp.reschedule === "1";
  const a = rescheduling && date ? await loadAvailability(pool, t, b.service_id, b.staff_id, date, id) : null;
  const slots = a ? getSlots(a.input) : [];
  const slotOk = slot && date && localDate(new Date(slot), t.timezone) === date && slots.some((s) => s.start.toISOString() === slot);

  return (
    <div className="grid gap-6">
      {sp.new === "1" && (
        <div role="status" className="rounded-lg bg-primary p-4 text-primary-foreground">
          <p className="font-heading text-2xl">You&apos;re booked!</p>
          <p className="text-sm">We&apos;ve emailed a confirmation to {b.customer_email}. Keep it: its link lets you cancel or reschedule.</p>
        </div>
      )}
      {sp.moved === "1" && <p role="status" className="rounded-lg bg-muted p-3">Your booking has a new time. We&apos;ve emailed you a new link.</p>}

      <section className="grid gap-2 rounded-lg border bg-card p-4">
        <div className="flex items-center gap-2">
          <h1 className="font-heading text-2xl">{b.service_name}</h1>
          <Badge variant={upcoming ? "default" : "secondary"}>{STATUS[b.status]}</Badge>
        </div>
        <p>{formatDateTime(b.start_at, t.timezone)} · {formatDuration(b.duration_min)}</p>
        <p className="text-muted-foreground">With {b.staff_name} · {formatPrice(b.price, t.currency, b.price_from)}, pay at the salon</p>
        {t.address && <p className="text-muted-foreground">{t.address}</p>}
        {upcoming && (
          <a href={`/${slug}/booking/${id}/ics?t=${encodeURIComponent(token)}`} className={buttonVariants({ variant: "outline", className: "justify-self-start" })}>Add to calendar</a>
        )}
      </section>

      {b.status === "cancelled" && <Link href={`/${slug}`} className={buttonVariants({ className: "justify-self-start" })}>Book again</Link>}

      {upcoming && !changeable && (
        <p className="text-sm text-muted-foreground">
          It&apos;s too close to your appointment to change it online.{t.phone && <> Call <a className="underline" href={`tel:${t.phone}`}>{formatPhone(t.phone)}</a>.</>}
        </p>
      )}

      {changeable && !rescheduling && (
        <div className="flex flex-wrap gap-2">
          <Link href={`${base}&reschedule=1`} className={buttonVariants()}>Reschedule</Link>
          <ActionForm action={cancelBooking.bind(null, slug, id, token)} submit="Cancel booking"><></></ActionForm>
        </div>
      )}

      {rescheduling && (
        <section className="grid gap-3">
          <h2 className="font-heading text-xl">Pick a new time with {b.staff_name}</h2>
          <DatePicker t={t} selected={date} href={(d) => `${base}&reschedule=1&date=${d}`} hidden={{ t: token, reschedule: "1" }} />
          {date && <SlotList slots={slots} tz={t.timezone} selected={slotOk ? slot : undefined} href={(s) => `${base}&reschedule=1&date=${date}&slot=${s}`} />}
          {slotOk && (
            <ActionForm action={rescheduleBooking.bind(null, slug, id, token, slot)} submit={`Move to ${formatDateTime(new Date(slot), t.timezone)}`}><></></ActionForm>
          )}
          <Link href={base} className="text-sm text-muted-foreground underline">Keep my current time</Link>
        </section>
      )}
    </div>
  );
}
