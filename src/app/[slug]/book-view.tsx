import { parsePhoneNumberFromString } from "libphonenumber-js";
import { ArrowLeft, Check, ChevronDown, ChevronLeft, ChevronRight, Clock, Users } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { ReactNode } from "react";
import { z } from "zod";
import { buttonVariants } from "@/components/ui/button";
import { addDays, getSlots, localDate, plansAt, type Slot } from "@/lib/availability";
import { loadAvailability, resolveVisit } from "@/lib/booking";
import { countryOptions } from "@/lib/country";
import { pool } from "@/lib/db";
import { formatDuration, formatExperience, formatPrice, formatTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { book } from "./(site)/book/actions";
import { ConfirmForm } from "./confirm-form";
import { getPublicTenant, isOpen, policyText } from "./data";
import { Unavailable } from "./parts";

type SP = Record<string, string | string[] | undefined>;
const one = (v: SP[string]) => (typeof v === "string" ? v : undefined);
const many = (v: SP[string]) => (Array.isArray(v) ? v : v ? [v] : []);
const valid = <T,>(schema: z.ZodType<T>, v: unknown) => { const r = schema.safeParse(v); return r.success ? r.data : undefined; };
const isUuid = (v: string) => z.uuid().safeParse(v).success;

const STEPS = [["service", "Service"], ["staff", "Staff"], ["date", "Date"], ["time", "Time"], ["details", "Details"]] as const;
type Step = (typeof STEPS)[number][0];
const TITLES: Record<Exclude<Step, "details">, string> = { service: "Choose your services", staff: "Who would you like?", date: "Pick a date", time: "Pick a time" };

const longDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const monthName = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en", { month: "long", year: "numeric", timeZone: "UTC" });
const monthEnd = (m: string) => addDays(`${addMonth(m, 1)}-01`, -1);
function addMonth(m: string, n: number) {
  const d = new Date(`${m}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
}
const card = "rounded-2xl border bg-card transition-colors";
const H1 = "font-heading text-3xl font-medium tracking-tight md:text-4xl";

/**
 * FR-28, one step per screen: service(s) and extras → staff (or anyone) → a date on the calendar → one of the salon's
 * free times (opening hours, staff hours and the slot interval from Settings) → details → review → confirm.
 * All choices live in the URL (`step` says which screen), so back/forward and sharing a link just work; only the
 * customer's details stay in the browser. base: "/slug" or "/slug/embed".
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
    month: valid(z.string().regex(/^\d{4}-\d{2}$/), one(sp.month)),
    step: STEPS.find(([k]) => k === sp.step)?.[0],
    with: valid(z.uuid(), one(sp.with)), // "Book with Ishara" on the team section: them, for every service they do
  };
  const chosen = state.service.length > 0 || !!state.bundle;
  const visit = chosen ? await resolveVisit(pool, t.id, { services: state.service, addons: state.addon, bundle: state.bundle ?? null, staff: state.staff }) : null;
  if (chosen && !visit) redirect(`${base}/book`); // something stopped being bookable: start again
  const mains = visit?.mains ?? [];

  const { rows: staffRows } = await pool.query<{ service_id: string; id: string; name: string; bio: string | null; photo_url: string | null; experience_years: number | null }>(
    `select ss.service_id, s.id, s.name, s.bio, s.photo_url, s.experience_years from staff s
       join staff_services ss on ss.tenant_id = s.tenant_id and ss.staff_id = s.id
      where s.tenant_id = $1 and ss.service_id = any($2) and s.is_active order by s.sort_order, s.name`,
    [t.id, mains.map((m) => m.service.id)],
  );
  const staffFor = (serviceId: string) => staffRows.filter((s) => s.service_id === serviceId);
  if (mains.some((m) => !staffFor(m.service.id).length)) redirect(`${base}/book`);
  if (state.with) mains.forEach((m, k) => { if (!state.staff[k] && staffFor(m.service.id).some((s) => s.id === state.with)) state.staff[k] = state.with!; });
  // Staff picked so far: a prefix of the mains, each still able to do its service.
  let picked = 0;
  while (picked < mains.length && (state.staff[picked] === "any" || staffFor(mains[picked].service.id).some((s) => s.id === state.staff[picked]))) picked++;
  const staff = state.staff.slice(0, picked);
  const staffName = (k: number) => staff[k] === "any" ? "Any available" : staffFor(mains[k].service.id).find((s) => s.id === staff[k])?.name;
  const allPicked = !!visit && picked === mains.length;

  const today = localDate(new Date(), t.timezone);
  const last = addDays(today, t.max_advance_days);
  const date = state.date && state.date >= today && state.date <= last ? state.date : undefined;
  // The calendar's month, and which of its days have a free time (one load for the month, getSlots per day).
  const month = [state.month, date?.slice(0, 7), today.slice(0, 7)].find((m) => m && m >= today.slice(0, 7) && m <= last.slice(0, 7))!;
  const from = `${month}-01` < today ? today : `${month}-01`, to = monthEnd(month) > last ? last : monthEnd(month);
  const availability = allPicked ? await loadAvailability(pool, t, visit.lines, from, [], to) : null;
  const days: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
  const free = new Set(availability ? days.filter((d) => getSlots({ ...availability.input, date: d }).length) : []);
  // The chosen day's times (it may sit in another month than the one shown).
  const dayInput = availability && date && (date >= from && date <= to ? { ...availability.input, date }
    : (await loadAvailability(pool, t, visit!.lines, date))?.input);
  const slots = dayInput ? getSlots(dayInput) : [];
  const slot = state.slot;
  const plan = slot && dayInput && localDate(new Date(slot), t.timezone) === date ? plansAt(dayInput, new Date(slot), 1)[0] : undefined;
  const total = plan && availability ? plan.reduce((sum, l, i) => sum + Number(availability.priceOf(i, l.staffId)), 0) : null;

  // The furthest screen the choices so far allow; without ?step, that's where a link lands (a menu's "Book" skips to Staff,
  // unless the service has extras to offer first).
  const reach = !visit ? 0 : !allPicked ? 1 : !date ? 2 : !plan ? 3 : 4;
  const asked = state.step ? STEPS.findIndex(([k]) => k === state.step) : reach === 1 && mains.some((m) => m.options.length) ? 0 : reach;
  // Staff asked for with everyone already picked (Continue again from Services): on to the date.
  const at = asked === 1 && allPicked ? 2 : Math.min(asked, reach);
  const step = STEPS[at][0];

  const href = (over: Partial<typeof state>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...state, staff, ...over })) for (const x of [v].flat()) if (x) p.append(k, x);
    return `${base}/book?${p}`;
  };
  const back = at === 0 ? base : href({ step: STEPS[at - 1][0], ...(at === 2 && { staff: staff.slice(0, -1), with: undefined }) });
  const stepHref = (i: number) => href({ step: STEPS[i][0], ...(i === 1 && { staff: [], with: undefined }) });

  // The summary beside every screen: what's chosen so far, each with a way back to change it.
  const duration = plan ? (+plan.at(-1)!.end - +plan[0].start) / 60_000
    : mains.reduce((n, m) => n + m.service.duration_min + m.addons.reduce((a, x) => a + x.duration_min, 0), 0);
  const estimate = visit?.bundle ? Number(visit.bundle.price)
    : mains.reduce((n, m) => n + Number(m.service.price) + m.addons.reduce((a, x) => a + Number(x.price), 0), 0);
  const fromPrice = mains.some((m) => m.service.price_from || m.addons.some((a) => a.price_from));
  const when = plan && slot ? `${longDay(date!)} at ${formatTime(new Date(slot), t.timezone)}` : date ? longDay(date) : null;
  const summary = visit && (
    <div className="grid gap-4 text-sm">
      <Row label={visit.bundle ? "Package" : mains.length > 1 ? "Services" : "Service"} change={at !== 0 ? stepHref(0) : undefined}>
        {visit.bundle && <span className="font-medium">{visit.bundle.name}</span>}
        {mains.map((m, k) => (
          <span key={k} className={cn("grid", visit.bundle && "text-muted-foreground")}>
            <span className={cn(!visit.bundle && "font-medium")}>{m.service.name}</span>
            {m.addons.map((a) => <span key={a.id} className="text-muted-foreground">+ {a.name}</span>)}
          </span>
        ))}
      </Row>
      {picked > 0 && (
        <Row label="Staff" change={at !== 1 ? stepHref(1) : undefined}>
          {mains.length === 1 ? <span>{staffName(0)}</span>
            : staff.map((_, k) => <span key={k}>{staffName(k)} <span className="text-muted-foreground">· {mains[k].service.name}</span></span>)}
        </Row>
      )}
      {when && <Row label="When" change={at !== 2 && at !== 3 ? stepHref(2) : undefined}><span>{when}</span></Row>}
      <div className="flex items-end justify-between gap-2 border-t pt-3">
        <span className="flex items-center gap-1.5 text-muted-foreground"><Clock aria-hidden className="size-4" /> {formatDuration(duration)}</span>
        <span className="text-right">
          <span className="block text-xs text-muted-foreground">{total === null ? "Estimated total" : "Total"}, paid at the salon</span>
          <span className="text-lg font-medium tabular-nums">{formatPrice(total ?? estimate, t.currency, fromPrice)}</span>
        </span>
      </div>
    </div>
  );

  return (
    <div className="mx-auto grid w-full max-w-6xl gap-6 px-4 py-6 md:py-10">
      <nav aria-label="Booking steps" className="grid gap-3">
        <div className="flex items-center justify-between gap-2 text-sm">
          <Link href={back} className="flex items-center gap-1 text-muted-foreground hover:text-foreground">
            <ArrowLeft aria-hidden className="size-4" /> {at === 0 ? t.name : "Back"}
          </Link>
          <span className="text-muted-foreground">Step {at + 1} of {STEPS.length}</span>
        </div>
        <ol className="grid grid-cols-5 gap-1.5">
          {STEPS.map(([k, label], i) => {
            const body = <>
              <span className={cn("h-1 rounded-full bg-foreground/10", i <= at && "bg-primary")} />
              <span className={cn("hidden text-xs sm:block", i === at ? "font-medium text-foreground" : "text-muted-foreground")}>{label}</span>
            </>;
            return (
              <li key={k} aria-current={i === at ? "step" : undefined}>
                {i < at ? <Link href={stepHref(i)} className="grid gap-1.5 hover:opacity-80">{body}</Link> : <span className="grid gap-1.5">{body}</span>}
              </li>
            );
          })}
        </ol>
      </nav>

      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <main className="grid min-w-0 gap-6">
          {/* Details: the form names its own two phases. */}
          {step !== "details" && <h1 className={H1}>
            {step === "staff" && mains.length > 1 ? `Who would you like for ${mains[picked].service.name}?` : TITLES[step]}
          </h1>}
          {summary && step !== "service" && (
            <details className="group rounded-2xl bg-muted/50 p-4 lg:hidden">
              <summary className="flex cursor-pointer list-none items-center gap-2 text-sm [&::-webkit-details-marker]:hidden">
                <span className="mr-auto truncate font-medium">{visit.bundle?.name ?? mains.map((m) => m.service.name).join(", ")}</span>
                <span className="shrink-0 tabular-nums">{formatPrice(total ?? estimate, t.currency, fromPrice)}</span>
                <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
              </summary>
              <div className="pt-4">{summary}</div>
            </details>
          )}

          {step === "service" && <ServiceStep t={t} state={state} visit={visit} href={href} summary={summary} next={href({ step: "staff" })} />}

          {step === "staff" && (
            <ul className="divide-y overflow-hidden rounded-2xl border bg-card">
              {[{ id: "any", name: "No preference", bio: "Whoever is free. Shows the most times.", photo_url: null, experience_years: null }, ...staffFor(mains[picked].service.id)].map((s) => (
                <li key={s.id}>
                  <Link href={href({ staff: [...staff, s.id], step: picked === mains.length - 1 ? "date" : "staff", slot: undefined })}
                    className="flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-primary/5">
                    {s.id === "any" ? <span className="grid size-10 shrink-0 place-items-center rounded-full bg-primary/10 text-primary"><Users aria-hidden className="size-5" /></span>
                      // eslint-disable-next-line @next/next/no-img-element -- any https host
                      : s.photo_url ? <img src={s.photo_url} alt="" width={40} height={40} className="size-10 shrink-0 rounded-full object-cover" />
                      : <span className="grid size-10 shrink-0 place-items-center rounded-full bg-muted font-heading text-lg">{s.name[0]}</span>}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{s.name}</span>
                      {(s.bio || s.experience_years != null) && (
                        <span className="block truncate text-xs text-muted-foreground">{[formatExperience(s.experience_years), s.bio].filter(Boolean).join(" · ")}</span>
                      )}
                    </span>
                    <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                  </Link>
                </li>
              ))}
            </ul>
          )}

          {step === "date" && (
            <div className="grid gap-4">
              <Calendar month={month} today={today} last={last} free={free} selected={date}
                monthHref={(m) => href({ month: m, slot: undefined })} dayHref={(d) => href({ date: d, step: "time", slot: undefined, month: undefined })} />
              <p className="text-sm text-muted-foreground">
                {free.size ? <>Days in bold have free times. The first is {longDay([...free][0])}. </> : <>No free times in {monthName(month).split(" ")[0]}. Try the next month. </>}
                Times are in {t.timezone.replaceAll("_", " ")}.
              </p>
            </div>
          )}

          {step === "time" && date && (
            <TimeStep date={date} slots={slots} tz={t.timezone} selected={plan ? slot : undefined}
              prev={[...free].filter((d) => d < date).at(-1)} next={[...free].find((d) => d > date)}
              dayHref={(d) => href({ date: d, slot: undefined })} slotHref={(s) => href({ slot: s, step: "details" })} calendar={stepHref(2)} />
          )}
          {step === "time" && slot && !plan && <p role="alert" className="text-sm text-destructive">That time was just taken. Pick another.</p>}

          {step === "details" && plan && slot && (
            <ConfirmForm
              action={book.bind(null, t.slug, base, { services: state.service, addons: state.addon, bundle: state.bundle ?? null, staff, slot })}
              countries={countryOptions} defaultCountry={t.phone ? parsePhoneNumberFromString(t.phone)?.country ?? "" : ""}
              heading={H1} salon={t.name} terms={t.booking_terms} retime={href({ step: "time", slot: undefined })}
              summary={<div className="rounded-2xl border p-4 lg:hidden">{summary}</div>}
              footnote={<>
                Pay at the salon. We email your confirmation with a link to cancel or reschedule. {policyText(t)}{" "}
                {t.booking_terms && <>By booking you agree to {t.name}&apos;s booking terms. </>}
                See our <Link href="/privacy" target="_blank" className="underline">privacy policy</Link>.
              </>}
            />
          )}
        </main>

        {/* The summary: always beside the steps on wide screens. */}
        <aside className="sticky top-24 hidden gap-4 rounded-2xl border bg-card p-5 lg:grid">
          <h2 className="font-heading text-xl">Your booking</h2>
          {summary ?? <p className="text-sm text-muted-foreground">Pick one or more services to start.</p>}
          {step === "service" && <Link href={href({ step: "staff" })} aria-disabled={!visit}
            className={buttonVariants({ size: "lg", className: cn("h-11", !visit && "pointer-events-none opacity-50") })}>Continue</Link>}
        </aside>
      </div>
    </div>
  );
}

function Row({ label, change, children }: { label: string; change?: string; children: ReactNode }) {
  return (
    <div className="grid gap-1">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">{label}</span>
        {change && <Link href={change} className="text-xs text-muted-foreground underline hover:text-foreground">Change</Link>}
      </div>
      {children}
    </div>
  );
}

type Visit = NonNullable<Awaited<ReturnType<typeof resolveVisit>>>;
type State = { service: string[]; addon: string[]; bundle?: string };

/** Step 1: tap services to add or remove them (up to 6) or pick one package; extras open under a picked service. */
async function ServiceStep({ t, state, visit, href, summary, next }: {
  t: { id: string; currency: string }; state: State; visit: Visit | null;
  href: (over: Partial<State & { step: Step; staff: string[]; slot: undefined }>) => string; summary: ReactNode; next: string;
}) {
  const [{ rows: services }, { rows: bundles }] = await Promise.all([
    pool.query<{ id: string; name: string; description: string | null; duration_min: number; price: string; price_from: boolean; category: string | null }>(
      `select v.id, v.name, v.description, v.duration_min, v.price, v.price_from, k.name category
         from services v left join service_categories k on k.tenant_id = v.tenant_id and k.id = v.category_id
        where v.tenant_id = $1 and v.is_active and not v.is_addon and exists (
          select 1 from staff_services ss join staff s on s.tenant_id = ss.tenant_id and s.id = ss.staff_id where ss.service_id = v.id and s.is_active)
        order by k.sort_order nulls last, k.name, v.sort_order, v.name`, [t.id]),
    pool.query<{ id: string; name: string; description: string | null; price: string; services: string[] }>(
      `select b.id, b.name, b.description, b.price, array(select service_id from bundle_services s where s.bundle_id = b.id order by position) services
         from bundles b where b.tenant_id = $1 and b.is_active order by b.sort_order, b.name`, [t.id]),
  ]);
  const byId = new Map(services.map((s) => [s.id, s]));
  const packages = bundles.filter((b) => b.services.length && b.services.every((id) => byId.has(id)));
  const groups = Map.groupBy(services, (s) => s.category ?? "Other services");
  const full = state.service.length >= 6;
  const reset = { step: "service" as const, staff: [], slot: undefined };
  const options = (id: string) => visit?.mains.find((m) => m.service.id === id);
  // Long menus fold: a category opens by itself when it holds a pick, or when the whole menu is short.
  const open = (picks: number, i: number) => picks > 0 || services.length <= 8 || (i === 0 && !visit);
  const row = "flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-muted/50";

  return (
    <div className="grid gap-3">
      {[...groups].map(([category, list], i) => {
        const picks = list.filter((s) => state.service.includes(s.id)).length;
        return (
          <Fold key={category} title={category} count={list.length} picks={picks} open={open(picks, i)}>
            {list.map((s) => {
              const on = state.service.includes(s.id);
              const m = on ? options(s.id) : undefined;
              return (
                <li key={s.id} className={cn(on && "bg-primary/5", !on && full && "opacity-50")}>
                  <Link scroll={false} aria-pressed={on} aria-disabled={!on && full}
                    href={href({ ...reset, bundle: undefined, service: on ? state.service.filter((x) => x !== s.id) : [...state.service, s.id], addon: on ? state.addon.filter((a) => !m?.options.some((o) => o.id === a)) : state.addon })}
                    className={cn(row, !on && full && "pointer-events-none")}>
                    <Tick on={on} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{s.name}</span>
                      {s.description && <span className="block truncate text-xs text-muted-foreground">{s.description}</span>}
                    </span>
                    <Price price={formatPrice(s.price, t.currency, s.price_from)} duration={formatDuration(s.duration_min)} />
                  </Link>
                  {m && m.options.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pr-4 pb-2.5 pl-12 text-xs">
                      <span className="text-muted-foreground">Extras:</span>
                      {m.options.map((o) => {
                        const added = state.addon.includes(o.id);
                        return (
                          <Link key={o.id} scroll={false} aria-pressed={added}
                            href={href({ ...reset, addon: added ? state.addon.filter((a) => a !== o.id) : [...state.addon, o.id] })}
                            className={cn("inline-flex items-center gap-1 rounded-full border bg-card px-2.5 py-1", added && "border-primary bg-primary text-primary-foreground")}>
                            {added ? <Check aria-hidden className="size-3" /> : "+"} {o.name}
                            <span className={cn("tabular-nums", added ? "opacity-80" : "text-muted-foreground")}>{formatPrice(o.price, t.currency, o.price_from)}</span>
                          </Link>
                        );
                      })}
                    </div>
                  )}
                </li>
              );
            })}
          </Fold>
        );
      })}
      {packages.length > 0 && (
        <Fold title="Packages" count={packages.length} picks={state.bundle ? 1 : 0} open={open(state.bundle ? 1 : 0, groups.size)}>
          {packages.map((b) => {
            const on = state.bundle === b.id;
            return (
              <li key={b.id} className={cn(on && "bg-primary/5")}>
                <Link scroll={false} aria-pressed={on} href={href({ ...reset, bundle: on ? undefined : b.id, service: [], addon: [] })} className={row}>
                  <Tick on={on} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{b.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">{b.services.map((id) => byId.get(id)!.name).join(" + ")}</span>
                  </span>
                  <Price price={formatPrice(b.price, t.currency)} duration={formatDuration(b.services.reduce((n, id) => n + byId.get(id)!.duration_min, 0))} />
                </Link>
              </li>
            );
          })}
        </Fold>
      )}
      {services.length === 0 && <p className="rounded-2xl bg-muted p-6 text-center text-muted-foreground">Nothing can be booked online right now. Please call the salon.</p>}

      {/* Phones: what's picked and Continue stay at the bottom of the screen while scrolling the menu. */}
      {visit && (
        <div className="sticky bottom-3 z-10 flex items-center gap-3 rounded-2xl border bg-card p-3 pl-4 shadow-lg lg:hidden">
          <details className="min-w-0 flex-1">
            <summary className="cursor-pointer list-none text-sm">
              <span className="block truncate font-medium">{visit.bundle?.name ?? `${state.service.length} service${state.service.length > 1 ? "s" : ""}`}</span>
              <span className="text-xs text-muted-foreground">Tap to see your booking</span>
            </summary>
            <div className="pt-3">{summary}</div>
          </details>
          <Link href={next} className={buttonVariants({ size: "lg", className: "h-11 shrink-0 self-start px-6" })}>Continue</Link>
        </div>
      )}
    </div>
  );
}

/** A category that folds away: its name, how many services, how many are picked. */
function Fold({ title, count, picks, open, children }: { title: string; count: number; picks: number; open: boolean; children: ReactNode }) {
  return (
    <details open={open} className="group overflow-hidden rounded-2xl border bg-card">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 transition-colors hover:bg-muted/50 [&::-webkit-details-marker]:hidden">
        <span className="font-heading text-lg">{title}</span>
        <span className="text-sm text-muted-foreground tabular-nums">{count}</span>
        {picks > 0 && <span className="rounded-full bg-primary px-2 py-0.5 text-xs text-primary-foreground">{picks} picked</span>}
        <ChevronDown aria-hidden className="ml-auto size-4 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <ul className="divide-y border-t">{children}</ul>
    </details>
  );
}

function Price({ price, duration }: { price: string; duration: string }) {
  return (
    <span className="shrink-0 text-right">
      <span className="block font-medium tabular-nums">{price}</span>
      <span className="block text-xs text-muted-foreground">{duration}</span>
    </span>
  );
}

function Tick({ on }: { on: boolean }) {
  return (
    <span aria-hidden className={cn("grid size-5 shrink-0 place-items-center rounded-full border-2", on ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground/40")}>
      {on && <Check className="size-3" strokeWidth={3} />}
    </span>
  );
}

/** A month grid, Monday first. Days with free times are bold and tappable; the rest are greyed out. */
function Calendar({ month, today, last, free, selected, monthHref, dayHref }: {
  month: string; today: string; last: string; free: Set<string>; selected?: string;
  monthHref: (m: string) => string; dayHref: (d: string) => string;
}) {
  const first = `${month}-01`;
  const lead = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7;
  const cells: (string | null)[] = [...Array(lead).fill(null)];
  for (let d = first; d <= monthEnd(month); d = addDays(d, 1)) cells.push(d);
  const prev = month > today.slice(0, 7) ? addMonth(month, -1) : null, next = month < last.slice(0, 7) ? addMonth(month, 1) : null;
  const arrow = "grid size-9 place-items-center rounded-full border hover:bg-muted";
  return (
    <div className={cn(card, "grid gap-4 p-4 sm:p-6")}>
      <div className="flex items-center justify-between">
        <h2 className="font-heading text-xl">{monthName(month)}</h2>
        <div className="flex gap-2">
          {prev ? <Link href={monthHref(prev)} scroll={false} aria-label="Previous month" className={arrow}><ChevronLeft className="size-4" /></Link>
            : <span className={cn(arrow, "opacity-30")}><ChevronLeft className="size-4" /></span>}
          {next ? <Link href={monthHref(next)} scroll={false} aria-label="Next month" className={arrow}><ChevronRight className="size-4" /></Link>
            : <span className={cn(arrow, "opacity-30")}><ChevronRight className="size-4" /></span>}
        </div>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-sm">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <span key={d} className="pb-2 text-xs text-muted-foreground">{d}</span>)}
        {cells.map((d, i) => {
          if (!d) return <span key={i} />;
          const n = Number(d.slice(8));
          const base = "mx-auto grid aspect-square w-full max-w-12 place-items-center rounded-full tabular-nums";
          if (!free.has(d)) return <span key={d} aria-disabled className={cn(base, "text-muted-foreground/40", d === today && "underline")}>{n}</span>;
          return (
            <Link key={d} href={dayHref(d)} aria-label={longDay(d)} aria-current={d === selected ? "date" : undefined}
              className={cn(base, "font-semibold hover:bg-primary/10", d === selected && "bg-primary text-primary-foreground hover:bg-primary", d === today && d !== selected && "ring-1 ring-primary/50")}>
              {n}
            </Link>
          );
        })}
      </div>
    </div>
  );
}

/** Step 4: the day's free times, grouped by part of the day, with the days before and after one tap away. */
function TimeStep({ date, slots, tz, selected, prev, next, dayHref, slotHref, calendar }: {
  date: string; slots: Slot[]; tz: string; selected?: string; prev?: string; next?: string;
  dayHref: (d: string) => string; slotHref: (iso: string) => string; calendar: string;
}) {
  const hour = (s: Slot) => Number(s.start.toLocaleString("en-GB", { timeZone: tz, hour: "2-digit", hourCycle: "h23" }));
  const parts = [["Morning", 0, 12], ["Afternoon", 12, 17], ["Evening", 17, 24]] as const;
  const arrow = "grid size-9 place-items-center rounded-full border hover:bg-muted";
  return (
    <div className="grid gap-6">
      <div className="flex items-center gap-3">
        {prev ? <Link href={dayHref(prev)} scroll={false} aria-label="Previous free day" className={arrow}><ChevronLeft className="size-4" /></Link> : <span className={cn(arrow, "opacity-30")}><ChevronLeft className="size-4" /></span>}
        <div className="grid flex-1 text-center">
          <span className="font-medium">{longDay(date)}</span>
          <Link href={calendar} className="text-sm text-muted-foreground underline hover:text-foreground">Change date</Link>
        </div>
        {next ? <Link href={dayHref(next)} scroll={false} aria-label="Next free day" className={arrow}><ChevronRight className="size-4" /></Link> : <span className={cn(arrow, "opacity-30")}><ChevronRight className="size-4" /></span>}
      </div>
      {!slots.length && (
        <div className="grid justify-items-center gap-3 rounded-2xl bg-muted/50 p-6 text-center">
          <p className="text-muted-foreground">No free times on this day.</p>
          {next ? <Link href={dayHref(next)} scroll={false} className={buttonVariants()}>See {longDay(next)}</Link>
            : <Link href={calendar} scroll={false} className={buttonVariants({ variant: "outline" })}>Pick another date</Link>}
        </div>
      )}
      {parts.map(([label, a, b]) => {
        const list = slots.filter((s) => hour(s) >= a && hour(s) < b);
        if (!list.length) return null;
        return (
          <section key={label} className="grid gap-3">
            <h2 className="text-sm font-medium text-muted-foreground">{label}</h2>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 xl:grid-cols-5">
              {list.map((s) => {
                const iso = s.start.toISOString();
                return (
                  <Link key={iso} href={slotHref(iso)}
                    className={cn("rounded-xl border bg-card py-3 text-center text-sm font-medium tabular-nums transition-colors hover:border-primary hover:bg-primary/5", iso === selected && "border-primary bg-primary text-primary-foreground hover:bg-primary")}>
                    {formatTime(s.start, tz)}
                  </Link>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
