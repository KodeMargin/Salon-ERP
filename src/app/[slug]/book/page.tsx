import { parsePhoneNumberFromString } from "libphonenumber-js";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { ActionForm, Field, SelectField } from "@/components/action-form";
import { buttonVariants } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { getSlots, localDate } from "@/lib/availability";
import { candidatesAt, loadAvailability } from "@/lib/booking";
import { countries } from "@/lib/country";
import { pool } from "@/lib/db";
import { formatDateTime, formatDuration, formatPrice } from "@/lib/format";
import { cn } from "@/lib/utils";
import { getPublicTenant, isOpen } from "../data";
import { DatePicker, SlotList, Unavailable } from "../parts";
import { book } from "./actions";

const countryOptions = [
  { value: "", label: "International (+…)" },
  ...countries.map((c) => ({ value: c.code, label: `${c.flag} ${c.name} ${c.callingCode}` })),
];

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);
const valid = <T,>(schema: z.ZodType<T>, v: unknown) => { const r = schema.safeParse(v); return r.success ? r.data : undefined; };

function Step({ n, title, done, change, children }: { n: number; title: string; done?: string; change?: string; children?: React.ReactNode }) {
  return (
    <section className="grid gap-3">
      <h2 className="flex items-baseline gap-2 font-heading text-xl">
        <span className="text-muted-foreground">{n}.</span> {title}
        {done && <span className="font-sans text-base font-medium">· {done}</span>}
        {change && <Link href={change} scroll={false} className="ml-auto font-sans text-sm text-muted-foreground underline">Change</Link>}
      </h2>
      {children}
    </section>
  );
}

/** FR-28 stepper. All state lives in the URL, so back/forward and sharing a link just work. */
export default async function BookPage({ params, searchParams }: PageProps<"/[slug]/book">) {
  const t = await getPublicTenant((await params).slug);
  if (!t) notFound();
  if (!isOpen(t)) return <Unavailable t={t} />;
  const sp = await searchParams;
  const serviceId = valid(z.uuid(), one(sp.service));
  if (!serviceId) redirect(`/${t.slug}`);
  const staffParam = valid(z.union([z.literal("any"), z.uuid()]), one(sp.staff));
  const date = valid(z.iso.date(), one(sp.date));
  const slot = valid(z.iso.datetime(), one(sp.slot));

  const [{ rows: [service] }, { rows: staff }] = await Promise.all([
    pool.query("select id, name, duration_min, price, price_from from services where tenant_id = $1 and id = $2 and is_active", [t.id, serviceId]),
    pool.query(
      `select s.id, s.name, s.bio, s.photo_url from staff s
         join staff_services ss on ss.tenant_id = s.tenant_id and ss.staff_id = s.id
        where s.tenant_id = $1 and ss.service_id = $2 and s.is_active order by s.sort_order, s.name`,
      [t.id, serviceId],
    ),
  ]);
  if (!service || !staff.length) redirect(`/${t.slug}`);
  const staffName = staffParam === "any" ? "Any available" : staff.find((s) => s.id === staffParam)?.name;
  const staffId = staffName ? staffParam : undefined;

  const href = (p: Record<string, string | undefined>) =>
    `/${t.slug}/book?${new URLSearchParams(Object.entries({ service: serviceId, ...p }).filter((e): e is [string, string] => !!e[1]))}`;

  const availability = staffId && date ? await loadAvailability(pool, t, serviceId, staffId === "any" ? null : staffId, date) : null;
  const slots = availability ? getSlots(availability.input) : [];
  const slotOk = slot && availability && localDate(new Date(slot), t.timezone) === date && candidatesAt(availability.input, new Date(slot)).length > 0;
  const defaultCountry = t.phone ? parsePhoneNumberFromString(t.phone)?.country ?? "" : "";

  return (
    <div className="grid gap-8">
      <Step n={1} title="Service" done={service.name} change={`/${t.slug}`}>
        <p className="text-sm text-muted-foreground">{formatDuration(service.duration_min)} · {formatPrice(service.price, t.currency, service.price_from)}</p>
      </Step>

      <Step n={2} title="Staff" done={staffName} change={staffId ? href({}) : undefined}>
        {!staffId && (
          <div className="grid gap-2">
            {[{ id: "any", name: "Any available", bio: "First free stylist", photo_url: null }, ...staff].map((s) => (
              <Link key={s.id} href={href({ staff: s.id })} scroll={false} className="flex items-center gap-3 rounded-lg border bg-card p-3 hover:border-primary">
                {/* eslint-disable-next-line @next/next/no-img-element -- any https host */}
                {s.photo_url ? <img src={s.photo_url} alt="" width={40} height={40} className="size-10 rounded-full object-cover" />
                  : <span className="grid size-10 place-items-center rounded-full bg-muted font-medium">{s.name[0]}</span>}
                <span className="grid">
                  <span className="font-medium">{s.name}</span>
                  {s.bio && <span className="line-clamp-2 text-sm text-muted-foreground">{s.bio}</span>}
                </span>
              </Link>
            ))}
          </div>
        )}
      </Step>

      {staffId && (
        <Step n={3} title="Date & time">
          <DatePicker t={t} selected={date} href={(d) => href({ staff: staffId, date: d })} hidden={{ service: serviceId, staff: staffId }} />
          {date && <SlotList slots={slots} tz={t.timezone} selected={slotOk ? slot : undefined} href={(s) => href({ staff: staffId, date, slot: s })} />}
          {slot && date && !slotOk && <p role="alert" className="text-sm text-destructive">That time is no longer available. Pick another.</p>}
        </Step>
      )}

      {slotOk && (
        <Step n={4} title="Your details">
          <p className={cn("rounded-lg bg-muted p-3 text-sm")}>
            {service.name} with {staffName} · {formatDateTime(new Date(slot), t.timezone)}
          </p>
          <ActionForm action={book.bind(null, t.slug, { service: serviceId, staff: staffId!, slot })} submit="Confirm booking">
            <Field label="Name" name="name" autoComplete="name" required maxLength={100} />
            <Field label="Email" name="email" type="email" autoComplete="email" required maxLength={200} />
            <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-2">
              <SelectField label="Country" name="phoneCountry" options={countryOptions} defaultValue={defaultCountry} autoComplete="tel-country-code" />
              <Field label="Phone" name="phone" type="tel" autoComplete="tel-national" required maxLength={30} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="note">Note for the salon (optional)</Label>
              <Textarea id="note" name="note" rows={2} maxLength={500} />
            </div>
            {/* Honeypot: hidden from people, bots fill it in. */}
            <div aria-hidden className="absolute -left-[9999px]">
              <label>Website <input name="website" tabIndex={-1} autoComplete="off" defaultValue="" /></label>
            </div>
            <p className="text-xs text-muted-foreground">
              Pay at the salon. We email your confirmation with a link to cancel or reschedule. See our <Link href="/privacy" className="underline">privacy policy</Link>.
            </p>
          </ActionForm>
        </Step>
      )}
      {!slotOk && staffId && date && slots.length > 0 && (
        <p className="text-sm text-muted-foreground">Times are in {t.timezone.replaceAll("_", " ")}.</p>
      )}
      <Link href={`/${t.slug}`} className={cn(buttonVariants({ variant: "ghost" }), "justify-self-start")}>← All services</Link>
    </div>
  );
}
