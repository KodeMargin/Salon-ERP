import { parsePhoneNumberFromString } from "libphonenumber-js";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { ActionForm, Field, SelectField } from "@/components/action-form";
import { buttonVariants } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { getSlots, localDate, plansAt } from "@/lib/availability";
import { loadAvailability, resolveVisit } from "@/lib/booking";
import { countryOptions } from "@/lib/country";
import { pool } from "@/lib/db";
import { formatDateTime, formatDuration, formatPrice } from "@/lib/format";
import { cn } from "@/lib/utils";
import { book } from "./(site)/book/actions";
import { getPublicTenant, isOpen, policyText } from "./data";
import { DatePicker, SlotList, Unavailable } from "./parts";


type SP = Record<string, string | string[] | undefined>;
const one = (v: SP[string]) => (typeof v === "string" ? v : undefined);
const many = (v: SP[string]) => (Array.isArray(v) ? v : v ? [v] : []);
const valid = <T,>(schema: z.ZodType<T>, v: unknown) => { const r = schema.safeParse(v); return r.success ? r.data : undefined; };
const isUuid = (v: string) => z.uuid().safeParse(v).success;

function Step({ n, title, done, change, children }: { n: number; title: string; done?: string; change?: string; children?: React.ReactNode }) {
  return (
    <section className="grid gap-3">
      <h2 className="flex items-baseline gap-2 font-heading text-lg font-medium">
        <span className="text-muted-foreground">{n}.</span> {title}
        {done && <span className="font-sans text-base font-medium">· {done}</span>}
        {change && <Link href={change} scroll={false} className="ml-auto font-sans text-sm text-muted-foreground underline">Change</Link>}
      </h2>
      {children}
    </section>
  );
}

/**
 * FR-28 stepper: services (1.21) or a package (1.17), extras (1.16), a staff member per service, time, details.
 * All state lives in the URL, so back/forward and sharing a link just work. base: "/slug" or "/slug/embed".
 */
export async function BookView({ slug, base, sp }: { slug: string; base: string; sp: SP }) {
  const t = await getPublicTenant(slug);
  if (!t) notFound();
  if (!isOpen(t)) return <Unavailable t={t} />;
  const state = {
    service: many(sp.service).filter(isUuid).slice(0, 6),
    addon: many(sp.addon).filter(isUuid).slice(0, 20),
    bundle: valid(z.uuid(), one(sp.bundle)),
    staff: many(sp.staff).filter((s) => s === "any" || isUuid(s)),
    date: valid(z.iso.date(), one(sp.date)),
    slot: valid(z.iso.datetime(), one(sp.slot)),
  };
  const visit = await resolveVisit(pool, t.id, { services: state.service, addons: state.addon, bundle: state.bundle ?? null, staff: state.staff });
  if (!visit) redirect(base);
  const { mains } = visit;

  const { rows: staffRows } = await pool.query<{ service_id: string; id: string; name: string; bio: string | null; photo_url: string | null }>(
    `select ss.service_id, s.id, s.name, s.bio, s.photo_url from staff s
       join staff_services ss on ss.tenant_id = s.tenant_id and ss.staff_id = s.id
      where s.tenant_id = $1 and ss.service_id = any($2) and s.is_active order by s.sort_order, s.name`,
    [t.id, mains.map((m) => m.service.id)],
  );
  const staffFor = (serviceId: string) => staffRows.filter((s) => s.service_id === serviceId);
  if (mains.some((m) => !staffFor(m.service.id).length)) redirect(base);
  // Staff picked so far: a prefix of the mains, each still able to do its service.
  let picked = 0;
  while (picked < mains.length && (state.staff[picked] === "any" || staffFor(mains[picked].service.id).some((s) => s.id === state.staff[picked]))) picked++;
  const staff = state.staff.slice(0, picked);
  const staffName = (k: number) => staff[k] === "any" ? "Any available" : staffFor(mains[k].service.id).find((s) => s.id === staff[k])?.name;

  const href = (over: Partial<typeof state>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...state, staff, ...over })) for (const x of [v].flat()) if (x) p.append(k, x);
    return `${base}/book?${p}`;
  };
  const allPicked = picked === mains.length;
  const availability = allPicked && state.date
    ? await loadAvailability(pool, t, visit.lines, state.date)
    : null;
  const slots = availability ? getSlots(availability.input) : [];
  const slot = state.slot;
  const plan = slot && availability && localDate(new Date(slot), t.timezone) === state.date ? plansAt(availability.input, new Date(slot), 1)[0] : undefined;
  const total = plan && availability ? plan.reduce((sum, l, i) => sum + Number(availability.priceOf(i, l.staffId)), 0) : null;
  const defaultCountry = t.phone ? parsePhoneNumberFromString(t.phone)?.country ?? "" : "";
  const others = visit.bundle ? [] : (await pool.query<{ id: string; name: string; duration_min: number; price: string; price_from: boolean }>(
    `select v.id, v.name, v.duration_min, v.price, v.price_from from services v
      where v.tenant_id = $1 and v.is_active and not v.is_addon and not (v.id = any($2)) and exists (
        select 1 from staff_services ss join staff s on s.tenant_id = ss.tenant_id and s.id = ss.staff_id where ss.service_id = v.id and s.is_active)
      order by v.sort_order, v.name`, [t.id, state.service])).rows;
  const hasExtras = mains.some((m) => m.options.length);
  const policy = policyText(t);
  let n = 0;

  return (
    <div className="grid gap-8">
      <Step n={++n} title={visit.bundle ? "Package" : mains.length > 1 ? "Services" : "Service"} change={visit.bundle ? base : undefined}
        done={visit.bundle ? `${visit.bundle.name} · ${formatPrice(visit.bundle.price, t.currency)}` : undefined}>
        <ul className="grid gap-1 text-sm">
          {mains.map((m, k) => (
            <li key={k} className="flex items-center gap-2">
              <span className="font-medium">{m.service.name}</span>
              <span className="text-muted-foreground">
                {formatDuration(m.service.duration_min)}{!visit.bundle && ` · ${formatPrice(m.service.price, t.currency, m.service.price_from)}`}
              </span>
              {!visit.bundle && mains.length > 1 && (
                <Link href={href({ service: state.service.filter((_, i) => i !== k), staff: staff.filter((_, i) => i !== k), date: undefined, slot: undefined })}
                  scroll={false} className="ml-auto text-muted-foreground underline">Remove</Link>
              )}
            </li>
          ))}
        </ul>
        {!visit.bundle && others.length > 0 && mains.length < 6 && (
          <details className="rounded-xl bg-muted/50 p-3 text-sm">
            <summary className="cursor-pointer font-medium">Add another service</summary>
            <ul className="grid gap-1 pt-2">
              {others.map((o) => (
                <li key={o.id}>
                  <Link href={href({ service: [...state.service, o.id], slot: undefined })} scroll={false} className="flex gap-2 rounded-md p-1 hover:bg-muted">
                    <span className="font-medium">+ {o.name}</span>
                    <span className="text-muted-foreground">{formatDuration(o.duration_min)} · {formatPrice(o.price, t.currency, o.price_from)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </details>
        )}
      </Step>

      {hasExtras && (
        <Step n={++n} title="Extras">
          {mains.filter((m) => m.options.length).map((m) => (
            <div key={m.service.id} className="grid gap-1 text-sm">
              {mains.length > 1 && <p className="text-muted-foreground">With {m.service.name}</p>}
              {m.options.map((o) => {
                const on = m.addons.some((a) => a.id === o.id);
                return (
                  <Link key={o.id} href={href({ addon: on ? state.addon.filter((a) => a !== o.id) : [...state.addon, o.id], slot: undefined })} scroll={false}
                    aria-pressed={on} className={cn("flex items-center gap-2 rounded-xl bg-card p-2 shadow-panel transition", on ? "bg-primary/5 ring-2 ring-primary/70" : "hover:shadow-raised")}>
                    <span aria-hidden className={cn("grid size-4 place-items-center rounded border text-[10px]", on && "border-primary bg-primary text-primary-foreground")}>{on && "✓"}</span>
                    <span className="font-medium">{o.name}</span>
                    <span className="ml-auto text-muted-foreground">+{formatDuration(o.duration_min)} · +{formatPrice(o.price, t.currency, o.price_from)}</span>
                  </Link>
                );
              })}
            </div>
          ))}
        </Step>
      )}

      <Step n={++n} title="Staff" done={mains.length === 1 ? staffName(0) : undefined} change={mains.length === 1 && picked ? href({ staff: [], date: undefined, slot: undefined }) : undefined}>
        {mains.length > 1 && staff.map((_, k) => (
          <p key={k} className="flex gap-2 text-sm">
            <span className="text-muted-foreground">{mains[k].service.name}:</span> <span className="font-medium">{staffName(k)}</span>
            <Link href={href({ staff: staff.slice(0, k), date: undefined, slot: undefined })} scroll={false} className="ml-auto text-muted-foreground underline">Change</Link>
          </p>
        ))}
        {!allPicked && (
          <div className="grid gap-2">
            {mains.length > 1 && <p className="text-sm font-medium">Who for {mains[picked].service.name}?</p>}
            {[{ id: "any", name: "Any available", bio: "First free stylist", photo_url: null }, ...staffFor(mains[picked].service.id)].map((s) => (
              <Link key={s.id} href={href({ staff: [...staff, s.id], slot: undefined })} scroll={false} className="flex items-center gap-3 rounded-xl bg-card p-3 shadow-panel transition hover:-translate-y-px hover:shadow-raised">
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

      {allPicked && (
        <Step n={++n} title="Date & time">
          <DatePicker t={t} selected={state.date} href={(d) => href({ date: d, slot: undefined })} hidden={[...new URLSearchParams(href({ date: undefined, slot: undefined }).split("?")[1])]} />
          {state.date && <SlotList slots={slots} tz={t.timezone} selected={plan ? slot : undefined} href={(s) => href({ slot: s })} />}
          {slot && state.date && !plan && <p role="alert" className="text-sm text-destructive">That time is no longer available. Pick another.</p>}
        </Step>
      )}

      {plan && slot && (
        <Step n={++n} title="Your details">
          <p className="rounded-lg bg-muted p-3 text-sm">
            {visit.lines.length > 1
              ? <>{mains.flatMap((m) => [m.service, ...m.addons]).map((s) => s.name).join(" + ")} · {formatDuration((+plan.at(-1)!.end - +plan[0].start) / 60_000)}</>
              : <>{mains[0].service.name} with {staffName(0)}</>}
            {" · "}{formatDateTime(new Date(slot), t.timezone)}
            {total !== null && <> · {formatPrice(total, t.currency, mains.some((m) => m.service.price_from))}</>}
          </p>
          <ActionForm action={book.bind(null, t.slug, base, { services: state.service, addons: state.addon, bundle: state.bundle ?? null, staff, slot })} submit="Confirm booking">
            <Field label="Name" name="name" autoComplete="name" required maxLength={100} />
            <Field label="Email" name="email" type="email" autoComplete="email" required maxLength={200} />
            <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-2">
              <SelectField label="Country code" name="phoneCountry" options={countryOptions} defaultValue={defaultCountry} />
              <Field label="Phone" name="phone" type="tel" autoComplete="tel-national" required maxLength={30} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="note">Note for the salon (optional)</Label>
              <Textarea id="note" name="note" rows={2} maxLength={500} />
            </div>
            {/* 1.41: optional marketing opt-in per channel; the booking itself never depends on it. */}
            <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
              <legend className="mb-1">Send me news and offers from {t.name} by (optional):</legend>
              {[["email", "Email"], ["sms", "SMS"], ["whatsapp", "WhatsApp"]].map(([v, label]) => (
                <label key={v} className="flex items-center gap-2">
                  <input type="checkbox" name="consent" value={v} className="size-4 accent-primary" /> {label}
                </label>
              ))}
            </fieldset>
            {/* Honeypot: hidden from people, bots fill it in. */}
            <div aria-hidden className="absolute -left-[9999px]">
              <label>Website <input name="website" tabIndex={-1} autoComplete="off" defaultValue="" /></label>
            </div>
            {/* 1.84: the salon's own terms, agreed to by booking */}
            {t.booking_terms && (
              <details className="rounded-xl bg-muted/50 p-3 text-xs text-muted-foreground">
                <summary className="cursor-pointer font-medium text-foreground">Booking terms</summary>
                <p className="pt-2 whitespace-pre-line">{t.booking_terms}</p>
              </details>
            )}
            <p className="text-xs text-muted-foreground">
              Pay at the salon. We email your confirmation with a link to cancel or reschedule. {policy && <>{policy} </>}
              {t.booking_terms && <>By booking you agree to {t.name}&apos;s booking terms. </>}
              See our <Link href="/privacy" target="_blank" className="underline">privacy policy</Link>.
            </p>
          </ActionForm>
        </Step>
      )}
      {!plan && allPicked && state.date && slots.length > 0 && (
        <p className="text-sm text-muted-foreground">Times are in {t.timezone.replaceAll("_", " ")}.</p>
      )}
      <Link href={base} className={cn(buttonVariants({ variant: "ghost" }), "justify-self-start")}>← All services</Link>
    </div>
  );
}
