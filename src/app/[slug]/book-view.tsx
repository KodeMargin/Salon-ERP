import { parsePhoneNumberFromString } from "libphonenumber-js";
import { ArrowLeft, ArrowRight, Check, ChevronDown, ChevronRight, Clock, Globe, Plus, ShieldCheck, Users } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { ReactNode } from "react";
import { z } from "zod";
import { buttonVariants } from "@/components/ui/button";
import { addDays, getSlots, localDate, plansAt } from "@/lib/availability";
import { loadAvailability, resolveVisit } from "@/lib/booking";
import { countryOptions } from "@/lib/country";
import { pool } from "@/lib/db";
import { formatDuration, formatExperience, formatPrice, formatTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { book } from "./(site)/book/actions";
import { ConfirmForm } from "./confirm-form";
import { getPublicTenant, isOpen, policyText } from "./data";
import { Calendar, card, longDay, monthEnd, monthName, TimeStep, Unavailable } from "./parts";

type SP = Record<string, string | string[] | undefined>;
const one = (v: SP[string]) => (typeof v === "string" ? v : undefined);
const many = (v: SP[string]) => (Array.isArray(v) ? v : v ? [v] : []);
const valid = <T,>(schema: z.ZodType<T>, v: unknown) => { const r = schema.safeParse(v); return r.success ? r.data : undefined; };
const isUuid = (v: string) => z.uuid().safeParse(v).success;

const STEPS = [["service", "Services"], ["staff", "Stylist"], ["date", "Date"], ["time", "Time"], ["details", "Confirm"]] as const;
type Step = (typeof STEPS)[number][0];
const TITLES: Record<Exclude<Step, "details">, string> = {
  service: "Choose your services",
  staff: "Choose a stylist",
  date: "Pick a date",
  time: "Pick a time",
};
const SUBTITLES: Record<Exclude<Step, "details">, string> = {
  service: "Select up to 6 services or a package to start your booking.",
  staff: "Select a preferred team member or choose no preference for the earliest times.",
  date: "Highlighted dates have available appointment slots.",
  time: "Choose a start time that works best for you.",
};

const H1 = "font-heading text-2xl font-semibold tracking-tight sm:text-3xl md:text-4xl";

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

  const { rows: staffRows } = await pool.query<{
    service_id: string; id: string; name: string; bio: string | null; photo_url: string | null; experience_years: number | null;
    level_name: string | null; level_price: string | null; level_duration: number | null;
  }>(
    `select ss.service_id, s.id, s.name, s.bio, s.photo_url, s.experience_years,
            lv.name level_name, lp.price level_price, lp.duration_min level_duration
       from staff s
       join staff_services ss on ss.tenant_id = s.tenant_id and ss.staff_id = s.id
       left join staff_levels lv on lv.tenant_id = s.tenant_id and lv.id = s.level_id
       left join service_level_prices lp on lp.tenant_id = s.tenant_id and lp.service_id = ss.service_id and lp.level_id = s.level_id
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
  const formattedTotal = formatPrice(total ?? estimate, t.currency, fromPrice);
  const summary = visit && (
    <div className="grid gap-4 text-sm">
      <Row label={visit.bundle ? "Package" : mains.length > 1 ? "Services" : "Service"} change={at !== 0 ? stepHref(0) : undefined}>
        {visit.bundle && <span className="font-medium text-foreground">{visit.bundle.name}</span>}
        {mains.map((m, k) => (
          <span key={k} className={cn("grid gap-0.5", visit.bundle && "text-muted-foreground")}>
            <span className={cn(!visit.bundle && "font-medium text-foreground")}>{m.service.name}</span>
            {m.addons.map((a) => <span key={a.id} className="text-xs text-muted-foreground">+ {a.name}</span>)}
          </span>
        ))}
      </Row>
      {picked > 0 && (
        <Row label="Stylist" change={at !== 1 ? stepHref(1) : undefined}>
          {mains.length === 1 ? <span className="font-medium text-foreground">{staffName(0)}</span>
            : staff.map((_, k) => (
              <span key={k} className="font-medium text-foreground">
                {staffName(k)} <span className="font-normal text-muted-foreground">· {mains[k].service.name}</span>
              </span>
            ))}
        </Row>
      )}
      {when && <Row label="When" change={at !== 2 && at !== 3 ? stepHref(2) : undefined}><span className="font-medium text-foreground">{when}</span></Row>}
      <div className="flex items-end justify-between gap-2 border-t border-border/80 pt-4">
        <span className="inline-flex items-center gap-1.5 text-muted-foreground">
          <Clock aria-hidden className="size-4" />
          <span>{formatDuration(duration)}</span>
        </span>
        <span className="text-right">
          <span className="block text-xs text-muted-foreground">{total === null ? "Estimated total" : "Total"}</span>
          <span className="text-xl font-semibold tabular-nums">{formattedTotal}</span>
        </span>
      </div>
      <p className="inline-flex items-center gap-1.5 rounded-xl bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
        <ShieldCheck aria-hidden className="size-3.5 shrink-0 text-primary" />
        <span>Pay at the salon · No prepayment required</span>
      </p>
    </div>
  );

  return (
    <div className="mx-auto grid w-full max-w-6xl gap-6 px-4 py-6 sm:px-6 md:py-10">
      <nav aria-label="Booking steps" className="grid gap-4">
        <div className="flex items-center justify-between gap-3 text-sm">
          <Link href={back} className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 -ml-2.5 font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
            <ArrowLeft aria-hidden className="size-4" />
            <span>{at === 0 ? `Back to ${t.name}` : "Back"}</span>
          </Link>
          <span className="rounded-full bg-muted px-3 py-1 text-xs font-medium text-muted-foreground sm:hidden">
            Step {at + 1} of {STEPS.length} · {STEPS[at][1]}
          </span>
        </div>

        <ol className="grid grid-cols-5 gap-2">
          {STEPS.map(([k, label], i) => {
            const done = i < at;
            const current = i === at;
            const inner = (
              <>
                <span className={cn("h-1.5 rounded-full transition-colors", i <= at ? "bg-primary" : "bg-foreground/10")} />
                <span className="hidden items-center gap-1.5 pt-1 text-xs sm:flex">
                  <span className={cn(
                    "grid size-5 shrink-0 place-items-center rounded-full text-[11px] font-semibold tabular-nums",
                    done ? "bg-primary text-primary-foreground" : current ? "bg-primary/15 text-primary ring-1 ring-primary/40" : "bg-muted text-muted-foreground",
                  )}>
                    {done ? <Check aria-hidden className="size-3" strokeWidth={3} /> : i + 1}
                  </span>
                  <span className={cn("truncate", current ? "font-semibold text-foreground" : done ? "font-medium text-foreground/80" : "text-muted-foreground")}>
                    {label}
                  </span>
                </span>
              </>
            );
            return (
              <li key={k} aria-current={current ? "step" : undefined}>
                {done ? (
                  <Link href={stepHref(i)} className="grid gap-1 transition-opacity hover:opacity-80">{inner}</Link>
                ) : (
                  <span className="grid gap-1">{inner}</span>
                )}
              </li>
            );
          })}
        </ol>
      </nav>

      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="grid min-w-0 gap-6">
          {/* Details: the form names its own two phases. */}
          {step !== "details" && (
            <div className="grid gap-1.5">
              <h1 className={H1}>
                {step === "staff" && mains.length > 1 ? `Who would you like for ${mains[picked].service.name}?` : TITLES[step]}
              </h1>
              <p className="text-sm text-muted-foreground sm:text-base">{SUBTITLES[step]}</p>
            </div>
          )}

          {summary && step !== "service" && (
            <details className={cn(card, "group p-4 lg:hidden")}>
              <summary className="flex cursor-pointer list-none items-center gap-2 text-sm [&::-webkit-details-marker]:hidden">
                <span className="mr-auto truncate font-medium">{visit.bundle?.name ?? mains.map((m) => m.service.name).join(", ")}</span>
                <span className="shrink-0 font-semibold tabular-nums">{formattedTotal}</span>
                <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
              </summary>
              <div className="mt-4 border-t border-border/70 pt-4">{summary}</div>
            </details>
          )}

          {step === "service" && (
            <ServiceStep
              t={t} state={state} visit={visit} href={href} summary={summary}
              totalLabel={formattedTotal} durationLabel={formatDuration(duration)}
              next={href({ step: "staff" })}
            />
          )}

          {step === "staff" && (
            <ul className="grid gap-3 sm:grid-cols-2">
              {[
                { id: "any", name: "No preference", bio: "Whoever is free first - shows the widest choice of times.", photo_url: null, experience_years: null, level_name: null, level_price: null, level_duration: null },
                ...staffFor(mains[picked].service.id),
              ].map((s) => {
                const curSvc = mains[picked].service;
                const showRate = s.id !== "any" && !visit?.bundle && (s.level_price != null || s.level_duration != null);
                return (
                <li key={s.id} className={cn(s.id === "any" && "sm:col-span-2")}>
                  <Link href={href({ staff: [...staff, s.id], step: picked === mains.length - 1 ? "date" : "staff", slot: undefined })}
                    className={cn(
                      card,
                      "group flex items-center gap-3.5 p-4 transition-all hover:border-primary/50 hover:shadow-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                      s.id === "any" && "bg-primary/[0.04] border-primary/25",
                    )}>
                    {s.id === "any" ? (
                      <span className="grid size-12 shrink-0 place-items-center rounded-full bg-primary/12 text-primary">
                        <Users aria-hidden className="size-5" />
                      </span>
                    ) : s.photo_url ? (
                      // eslint-disable-next-line @next/next/no-img-element -- any https host
                      <img src={s.photo_url} alt="" width={48} height={48} className="size-12 shrink-0 rounded-full object-cover ring-1 ring-border" />
                    ) : (
                      <span className="grid size-12 shrink-0 place-items-center rounded-full bg-muted font-heading text-lg font-medium text-muted-foreground">{s.name[0]}</span>
                    )}
                    <span className="grid min-w-0 flex-1 gap-0.5">
                      <span className="flex items-center gap-2">
                        <span className="truncate font-semibold text-foreground transition-colors group-hover:text-primary">{s.name}</span>
                        {s.level_name && <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">{s.level_name}</span>}
                      </span>
                      {(s.bio || s.experience_years != null) && (
                        <span className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                          {[formatExperience(s.experience_years), s.bio].filter(Boolean).join(" · ")}
                        </span>
                      )}
                      {showRate && (
                        <span className="text-xs font-medium text-foreground tabular-nums">
                          {formatPrice(s.level_price ?? curSvc.price, t.currency, curSvc.price_from)} · {formatDuration(s.level_duration ?? curSvc.duration_min)}
                        </span>
                      )}
                    </span>
                    <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
                  </Link>
                </li>
                );
              })}
            </ul>
          )}

          {step === "date" && (
            <div className="grid gap-4">
              <Calendar month={month} today={today} last={last} free={free} selected={date}
                monthHref={(m) => href({ month: m, slot: undefined })} dayHref={(d) => href({ date: d, step: "time", slot: undefined, month: undefined })} />
              <p className="inline-flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
                <Globe aria-hidden className="size-4 shrink-0" />
                <span>
                  {free.size ? <>Earliest available: <span className="font-medium text-foreground">{longDay([...free][0])}</span>. </> : <>No free times in {monthName(month).split(" ")[0]}. Try the next month. </>}
                  Times shown in {t.timezone.replaceAll("_", " ")}.
                </span>
              </p>
            </div>
          )}

          {step === "time" && date && (
            <TimeStep date={date} slots={slots} tz={t.timezone} selected={plan ? slot : undefined}
              prev={[...free].filter((d) => d < date).at(-1)} next={[...free].find((d) => d > date)}
              dayHref={(d) => href({ date: d, slot: undefined })} slotHref={(s) => href({ slot: s, step: "details" })} calendar={stepHref(2)} />
          )}
          {step === "time" && slot && !plan && (
            <p role="alert" className="rounded-xl border border-destructive/20 bg-destructive/5 px-4 py-3 text-sm text-destructive">
              That time was just taken. Please pick another available slot.
            </p>
          )}

          {step === "details" && plan && slot && (
            <ConfirmForm
              action={book.bind(null, t.slug, base, { services: state.service, addons: state.addon, bundle: state.bundle ?? null, staff, slot })}
              countries={countryOptions} defaultCountry={t.phone ? parsePhoneNumberFromString(t.phone)?.country ?? "" : ""}
              heading={H1} salon={t.name} policy={policyText(t)} terms={t.booking_terms} retime={href({ step: "time", slot: undefined })}
              summary={<div className={cn(card, "p-4 lg:hidden")}>{summary}</div>}
              footnote={<>
                Pay at the salon. We email your confirmation with a link to cancel or reschedule.{" "}
                {t.booking_terms && <>By booking you agree to {t.name}&apos;s booking terms. </>}
                See our <Link href="/privacy" target="_blank" className="underline">privacy policy</Link>.
              </>}
            />
          )}
        </div>

        {/* The summary: always beside the steps on wide screens. */}
        <aside className={cn(card, "sticky top-24 hidden gap-5 p-6 lg:grid")}>
          <div className="flex items-center justify-between gap-2 border-b border-border/70 pb-3.5">
            <h2 className="font-heading text-xl font-medium">Your booking</h2>
            {visit && <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary">Step {at + 1}/5</span>}
          </div>
          {summary ?? <p className="text-sm leading-relaxed text-muted-foreground">Pick one or more services to see your estimated time and total here.</p>}
          {step === "service" && (
            <Link href={href({ step: "staff" })} aria-disabled={!visit}
              className={buttonVariants({ size: "lg", className: cn("h-11 gap-2", !visit && "pointer-events-none opacity-50") })}>
              <span>Continue</span>
              <ArrowRight aria-hidden className="size-4" />
            </Link>
          )}
        </aside>
      </div>
    </div>
  );
}

function Row({ label, change, children }: { label: string; change?: string; children: ReactNode }) {
  return (
    <div className="grid gap-1">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted-foreground">{label}</span>
        {change && <Link href={change} className="text-xs font-medium text-primary underline-offset-4 hover:underline">Change</Link>}
      </div>
      {children}
    </div>
  );
}

type Visit = NonNullable<Awaited<ReturnType<typeof resolveVisit>>>;
type State = { service: string[]; addon: string[]; bundle?: string };

/** Step 1: tap services to add or remove them (up to 6) or pick one package; extras open under a picked service. */
async function ServiceStep({ t, state, visit, href, summary, totalLabel, durationLabel, next }: {
  t: { id: string; currency: string }; state: State; visit: Visit | null;
  href: (over: Partial<State & { step: Step; staff: string[]; slot: undefined }>) => string;
  summary: ReactNode; totalLabel: string; durationLabel: string; next: string;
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
  const row = "flex items-start gap-3.5 px-4 py-3.5 transition-colors hover:bg-muted/50 sm:px-5 sm:py-4";

  return (
    <div className="grid gap-4">
      {[...groups].map(([category, list], i) => {
        const picks = list.filter((s) => state.service.includes(s.id)).length;
        return (
          <Fold key={category} title={category} count={list.length} picks={picks} open={open(picks, i)}>
            {list.map((s) => {
              const on = state.service.includes(s.id);
              const m = on ? options(s.id) : undefined;
              return (
                <li key={s.id} className={cn("transition-colors", on && "bg-primary/[0.05]", !on && full && "opacity-50")}>
                  <Link scroll={false} aria-pressed={on} aria-disabled={!on && full}
                    href={href({ ...reset, bundle: undefined, service: on ? state.service.filter((x) => x !== s.id) : [...state.service, s.id], addon: on ? state.addon.filter((a) => !m?.options.some((o) => o.id === a)) : state.addon })}
                    className={cn(row, !on && full && "pointer-events-none")}>
                    <Tick on={on} />
                    <span className="grid min-w-0 flex-1 gap-1">
                      <span className="font-medium text-foreground">{s.name}</span>
                      {s.description && <span className="line-clamp-2 text-xs leading-relaxed text-muted-foreground sm:text-sm">{s.description}</span>}
                    </span>
                    <Price price={formatPrice(s.price, t.currency, s.price_from)} duration={formatDuration(s.duration_min)} />
                  </Link>
                  {m && m.options.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 border-t border-border/50 bg-muted/30 px-4 py-3 sm:pl-14">
                      <span className="text-xs font-medium text-muted-foreground">Optional extras:</span>
                      {m.options.map((o) => {
                        const added = m.addons.some((a) => a.id === o.id);
                        const takenElsewhere = !added && state.addon.includes(o.id);
                        if (takenElsewhere) return null;
                        return (
                          <Link key={o.id} scroll={false} aria-pressed={added}
                            href={href({ ...reset, addon: added ? state.addon.filter((a) => a !== o.id) : [...state.addon, o.id] })}
                            className={cn(
                              "inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                              added ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground hover:border-primary/50",
                            )}>
                            {added ? <Check aria-hidden className="size-3" strokeWidth={2.5} /> : <Plus aria-hidden className="size-3" />}
                            <span>{o.name}</span>
                            <span className={cn("tabular-nums", added ? "opacity-85" : "text-muted-foreground")}>{formatPrice(o.price, t.currency, o.price_from)}</span>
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
              <li key={b.id} className={cn("transition-colors", on && "bg-primary/[0.05]")}>
                <Link scroll={false} aria-pressed={on} href={href({ ...reset, bundle: on ? undefined : b.id, service: [], addon: [] })} className={row}>
                  <Tick on={on} />
                  <span className="grid min-w-0 flex-1 gap-1">
                    <span className="font-medium text-foreground">{b.name}</span>
                    <span className="line-clamp-2 text-xs leading-relaxed text-muted-foreground sm:text-sm">{b.services.map((id) => byId.get(id)!.name).join(" + ")}</span>
                  </span>
                  <Price price={formatPrice(b.price, t.currency)} duration={formatDuration(b.services.reduce((n, id) => n + byId.get(id)!.duration_min, 0))} />
                </Link>
              </li>
            );
          })}
        </Fold>
      )}
      {services.length === 0 && (
        <p className={cn(card, "p-8 text-center text-muted-foreground")}>Nothing can be booked online right now. Please call the salon.</p>
      )}

      {/* Phones & tablets: total, duration and Continue stay pinned at the bottom while scrolling the menu. */}
      {visit && (
        <div className="sticky bottom-3 z-10 flex items-center gap-3 rounded-2xl border border-border bg-card/95 p-3 pl-4 shadow-raised backdrop-blur-md lg:hidden">
          <details className="min-w-0 flex-1">
            <summary className="cursor-pointer list-none text-sm [&::-webkit-details-marker]:hidden">
              <span className="flex items-baseline gap-2">
                <span className="font-semibold tabular-nums">{totalLabel}</span>
                <span className="text-xs text-muted-foreground">· {durationLabel}</span>
              </span>
              <span className="block truncate text-xs text-muted-foreground">
                {visit.bundle?.name ?? `${state.service.length} service${state.service.length > 1 ? "s" : ""}`} · Tap for details
              </span>
            </summary>
            <div className="mt-3 border-t border-border/70 pt-3">{summary}</div>
          </details>
          <Link href={next} className={buttonVariants({ size: "lg", className: "h-11 shrink-0 gap-1.5 self-start px-5" })}>
            <span>Continue</span>
            <ArrowRight aria-hidden className="size-4" />
          </Link>
        </div>
      )}
    </div>
  );
}

/** A category that folds away: its name, how many services, how many are picked. */
function Fold({ title, count, picks, open, children }: { title: string; count: number; picks: number; open: boolean; children: ReactNode }) {
  return (
    <details open={open} className={cn(card, "group overflow-hidden")}>
      <summary className="flex cursor-pointer list-none items-center gap-2.5 px-4 py-4 transition-colors hover:bg-muted/40 sm:px-5 [&::-webkit-details-marker]:hidden">
        <span className="font-heading text-lg font-medium">{title}</span>
        <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground tabular-nums">{count}</span>
        {picks > 0 && <span className="rounded-full bg-primary px-2.5 py-0.5 text-xs font-medium text-primary-foreground">{picks} selected</span>}
        <ChevronDown aria-hidden className="ml-auto size-4 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <ul className="divide-y divide-border/70 border-t border-border/70">{children}</ul>
    </details>
  );
}

function Price({ price, duration }: { price: string; duration: string }) {
  return (
    <span className="shrink-0 text-right">
      <span className="block font-semibold tabular-nums">{price}</span>
      <span className="inline-flex items-center justify-end gap-1 text-xs text-muted-foreground">
        <Clock aria-hidden className="size-3" />
        <span>{duration}</span>
      </span>
    </span>
  );
}

function Tick({ on }: { on: boolean }) {
  return (
    <span aria-hidden className={cn(
      "mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border-2 transition-colors",
      on ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground/35 bg-background",
    )}>
      {on && <Check className="size-3" strokeWidth={3} />}
    </span>
  );
}
