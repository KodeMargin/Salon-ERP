// The salon's website, with no server imports: the public page renders it on the server, and the editor's live
// preview (/[slug]/preview) renders it in the browser as the owner edits.
import { Globe } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { buttonVariants } from "@/components/ui/button";
import { formatPhone } from "@/lib/country";
import { WEEK, formatDate, formatDuration, formatExperience, formatPrice } from "@/lib/format";
import { imageUrl, pageStyle, SECTIONS, THEMES, type Section, type Site } from "@/lib/site";
import { cn } from "@/lib/utils";
import type { PublicTenant } from "./data";

/** The tenant fields the page shows: all public, so the preview can be handed them. */
export type PageTenant = Pick<PublicTenant, "slug" | "name" | "logo_url" | "about" | "address" | "phone" | "email" | "website" | "instagram" | "facebook" | "tiktok" | "currency">;
export const pageTenant = (t: PublicTenant): PageTenant => ({
  slug: t.slug, name: t.name, logo_url: t.logo_url, about: t.about, address: t.address, phone: t.phone, email: t.email,
  website: t.website, instagram: t.instagram, facebook: t.facebook, tiktok: t.tiktok, currency: t.currency,
});

type Service = {
  id: string; name: string; category: string | null; category_id: string | null; description: string | null; duration_min: number;
  price: string; min_price: string; price_from: boolean;
};
type Bundle = { id: string; name: string; description: string | null; price: string; services: string[] };
type Staff = { id: string; name: string; bio: string | null; photo_url: string | null; level: string | null; experience_years: number | null; does: string[] };
type Hours = { weekday: number; open: string; close: string };
type Closure = { date: string; reason: string | null };
/**
 * What loadPage (salon-view.tsx) reads for the page. policy: the cancellation policy and booking terms, as text.
 * weekday: today's, in the salon's time zone; closedToday: a closure today.
 */
export type PageData = {
  services: Service[]; bundles: Bundle[]; team: Staff[]; hours: Hours[]; closures: Closure[]; policy: string;
  weekday: number; closedToday: boolean;
};

const container = "mx-auto w-full max-w-6xl px-5 md:px-8";
/** The theme's display face (--display) for the name and headings; Fraunces' soft axis where the theme sets it. */
const display = "[font-family:var(--display)] [font-variation-settings:var(--display-axes,normal)]";
type Look = (typeof THEMES)[keyof typeof THEMES];
/** Headlines: the display face, in capitals where the template sets them. */
const headline = (th: Look) => cn(display, th.caps && "uppercase");
/** Names on photos and cards: the template's script face in italic (Blush), else the headline face. */
const named = (th: Look) => ("script" in th ? "[font-family:var(--script)] italic" : headline(th));

/** The theme as the wrapper's style and classes; `dark` so dark: variants match a dark theme. Callers add themeFonts (fonts.ts). */
export function themeProps(site: Site, brandColor: string | null) {
  return {
    style: pageStyle(site, brandColor),
    className: cn(THEMES[site.theme].dark && "dark", "flex flex-1 flex-col bg-background text-foreground"),
  };
}

const visible = (s: Section) => s.visible || s.type === "services"; // services always show: booking starts there
const INFO = ["hours", "location", "contact"] as const;
const isInfo = (s: Section) => (INFO as readonly string[]).includes(s.type);
type Block = { id: string; label: string; sections: Section[] };

/**
 * The page's blocks in the owner's order. Hours, location and contact next to each other become one "Visit us" block
 * (a row of columns), so a few short facts don't each take a full-width band. id: the anchor the header links to.
 */
function blocks(site: Site, embed: boolean): Block[] {
  const out: Block[] = [];
  site.sections.forEach((s, i) => {
    if (!visible(s) || (embed && s.type === "hero")) return;
    const last = out.at(-1);
    if (isInfo(s) && last?.sections.every(isInfo)) {
      last.sections.push(s);
      Object.assign(last, { id: "visit", label: "Visit us" });
      return;
    }
    out.push({ id: s.type === "text" ? `text-${i}` : s.type, label: s.heading || SECTIONS[s.type], sections: [s] });
  });
  return out;
}

type Social = "instagram" | "facebook" | "tiktok" | "website";
const socials = (t: PageTenant) => [
  t.instagram && ["instagram", "Instagram", `https://instagram.com/${t.instagram}`],
  t.facebook && ["facebook", "Facebook", `https://facebook.com/${t.facebook}`],
  t.tiktok && ["tiktok", "TikTok", `https://tiktok.com/@${t.tiktok}`],
  t.website && ["website", new URL(t.website).hostname.replace(/^www\./, ""), t.website],
].filter((l): l is [Social, string, string] => !!l);

/** Brand marks drawn as 24px line icons to sit with Lucide's (Lucide has no brand icons); the website gets a globe. */
function SocialIcon({ kind }: { kind: Social }) {
  if (kind === "website") return <Globe aria-hidden className="size-5" />;
  return (
    <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="size-5">
      {kind === "instagram" && <><rect x="2" y="2" width="20" height="20" rx="5" /><circle cx="12" cy="12" r="4" /><path d="M17.5 6.5h.01" /></>}
      {kind === "facebook" && <path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z" />}
      {kind === "tiktok" && <path d="M9 12a4 4 0 1 0 4 4V3a5 5 0 0 0 5 5" />}
    </svg>
  );
}

/** The salon's social links as a row of round icon buttons, each named for screen readers and on hover. */
function SocialLinks({ links }: { links: [Social, string, string][] }) {
  return (
    <ul className="flex flex-wrap gap-2">
      {links.map(([kind, label, href]) => (
        <li key={href}>
          <a href={href} target="_blank" rel="noopener" aria-label={label} title={label}
            className="grid size-10 place-items-center rounded-full text-muted-foreground ring-1 ring-border transition-colors hover:bg-primary hover:text-primary-foreground hover:ring-primary">
            <SocialIcon kind={kind} />
          </a>
        </li>
      ))}
    </ul>
  );
}

/** Header links: sections that have something to show, as far as the page knows without its data. */
function navItems(site: Site, t: PageTenant) {
  const has = (s: Section) =>
    s.type === "about" ? !!t.about : s.type === "gallery" ? site.gallery.length > 0 : s.type === "location" ? !!t.address
      : s.type === "text" ? !!(s.heading && s.body) : !["hero", "highlights", "policy", "packages"].includes(s.type); // packages sit under the price list
  return blocks(site, false).filter((b) => b.sections.some(has)).map((b) => ({ id: b.id, label: b.label }));
}

/** The website around every page: header with the section links and Book, the theme, and the footer. className: themeFonts. */
export function SiteFrame({ t, site, brandColor, className, children }: {
  t: PageTenant; site: Site; brandColor: string | null; className?: string; children: ReactNode;
}) {
  const theme = themeProps(site, brandColor);
  const th = THEMES[site.theme];
  const home = `/${t.slug}`;
  const links = socials(t);
  const brand = (
    <Link href={home} className="mr-auto flex min-w-0 items-center gap-3">
      {/* eslint-disable-next-line @next/next/no-img-element -- an upload or any https host, set per salon */}
      {t.logo_url && <img src={t.logo_url} alt="" width={36} height={36} className="size-9 shrink-0 rounded-full object-cover" />}
      <span className={cn(headline(th), "truncate text-xl font-semibold tracking-tight")}>{t.name}</span>
    </Link>
  );
  const nav = (
    <nav aria-label="Sections" className="hidden items-center gap-6 text-sm text-muted-foreground md:flex">
      {navItems(site, t).map((n) => <a key={n.id} href={`${home}#${n.id}`} className="hover:text-foreground">{n.label}</a>)}
    </nav>
  );
  return (
    <div style={theme.style} className={cn(theme.className, className)}>
      {th.nav === "float" ? (
        // Artisan: a pill that floats over the cover (SalonPage pulls a leading cover up under it) and stays on scroll.
        <header className="sticky top-0 z-30 h-[4.25rem] px-3 pt-3 md:px-6">
          <div className="mx-auto flex h-14 max-w-6xl items-center gap-6 rounded-full bg-background/90 pr-2 pl-3 shadow-panel ring-1 ring-foreground/10 backdrop-blur md:pl-5">
            {brand}
            {nav}
            <a href={`${home}#services`} className={cn(buttonVariants({ size: "lg" }), "h-10 rounded-full px-5")}>Book now</a>
          </div>
        </header>
      ) : (
        <header className="sticky top-0 z-30 border-t-4 border-t-primary border-b border-b-border bg-background">
          <div className={cn(container, "flex h-16 items-center gap-6")}>
            {brand}
            {nav}
            <a href={`${home}#services`} className={cn(buttonVariants({ size: "lg" }), "px-4")}>Book now</a>
          </div>
        </header>
      )}

      <main className="flex-1">{children}</main>

      <footer className="border-t border-border bg-card text-sm">
        <div className={cn(container, "grid gap-10 py-14 md:grid-cols-[2fr_1fr_1fr]")}>
          <div className="grid content-start gap-2">
            <p className={cn(headline(th), "text-2xl font-semibold tracking-tight")}>{t.name}</p>
            {t.address && <p className="max-w-xs whitespace-pre-line text-muted-foreground">{t.address}</p>}
          </div>
          {(t.phone || t.email) && (
            <div className="grid content-start gap-2">
              <h2 className="font-medium">Contact</h2>
              {t.phone && <a href={`tel:${t.phone}`} className="text-muted-foreground hover:text-foreground">{formatPhone(t.phone)}</a>}
              {t.email && <a href={`mailto:${t.email}`} className="break-all text-muted-foreground hover:text-foreground">{t.email}</a>}
            </div>
          )}
          {links.length > 0 && (
            <div className="grid content-start gap-2">
              <h2 className="font-medium">Follow</h2>
              <SocialLinks links={links} />
            </div>
          )}
        </div>
        <div className={cn(container, "flex flex-wrap gap-x-5 gap-y-1 border-t border-border py-6 text-xs text-muted-foreground")}>
          <Link href="/privacy" className="hover:underline">Privacy</Link>
          <Link href="/terms" className="hover:underline">Terms</Link>
          <span>Booking by Aura</span>
          {/* 1.84 cookie notice: true while public pages set no cookies (the auth proxy only runs on /app and /admin) */}
          <span>No cookies or tracking on this page</span>
        </div>
      </footer>
    </div>
  );
}

/** For the booking and manage pages inside SiteFrame: a form reads best in one narrow column. */
export function Narrow({ children }: { children: ReactNode }) {
  return <div className="mx-auto w-full max-w-xl px-4 py-8 md:py-12">{children}</div>;
}

/**
 * The salon's home page: the owner's sections (tenants.site, src/lib/site.ts) in their order, each a full-width band
 * (or a rounded panel, Soft), laid out by the template. base: "/slug" or "/slug/embed"; the embed has no cover (the
 * host page has its own header).
 */
export function SalonPage({ t, site, data, base }: { t: PageTenant; site: Site; data: PageData; base: string }) {
  const embed = base.endsWith("/embed");
  const th = THEMES[site.theme];
  const today = data.closedToday ? "Closed today"
    : data.hours.some((h) => h.weekday === data.weekday)
      ? `Open today ${data.hours.filter((h) => h.weekday === data.weekday).map((h) => `${h.open} - ${h.close}`).join(", ")}`
      : data.hours.length ? "Closed today" : null;
  const highlights = (s: Section) => (s.items ?? []).filter((i) => i.title);

  /** One section's content, or null when it has nothing to show (then the block is left out). */
  const render = (s: Section, inGroup: boolean): ReactNode => {
    switch (s.type) {
      case "about":
        return t.about && <About text={t.about} photo={site.gallery[0]} />;
      case "highlights":
        return highlights(s).length > 0 && <Highlights th={th} items={highlights(s)} raised={false} />;
      case "services":
        if (!data.services.length) return <p className="text-lg text-muted-foreground">Services you can book online will appear here.</p>;
        return <Menu th={th} layout={s.layout} groups={[...Map.groupBy(data.services, (v) => v.category_id)].map(([id, list]) => ({
          category: list[0].category, photo: id ? site.photos[id] : undefined, items: list.map((v) => ({
            id: v.id, name: v.name, description: v.description, href: `${base}/book?service=${v.id}`,
            price: formatPrice(v.min_price, t.currency, v.price_from), duration: formatDuration(v.duration_min),
          })),
        }))} />;
      case "packages":
        return data.bundles.length > 0 && <Menu th={th} layout={s.layout === "photos" ? "grid" : s.layout} groups={[{ category: null, items: data.bundles.map((b) => ({
          id: b.id, name: b.name, description: [b.services.join(" + "), b.description].filter(Boolean).join(". "),
          href: `${base}/book?bundle=${b.id}`, price: formatPrice(b.price, t.currency), duration: null,
        })) }]} />;
      case "team": {
        // Level, what they do (from their services), bio, and a way to book them: something to read even without a bio.
        const about = (p: Staff) => <>
          {(p.level || p.experience_years != null) && (
            <span className="text-sm">{[p.level, formatExperience(p.experience_years)].filter(Boolean).join(" · ")}</span>
          )}
          {p.does.length > 0 && <span className="text-sm text-muted-foreground">{p.does.slice(0, 4).join(", ")}</span>}
          {p.bio && <span className="line-clamp-3 text-sm">{p.bio}</span>}
          <a href={`${base}/book?with=${p.id}`} className="w-fit text-sm font-medium text-primary underline-offset-4 hover:underline">Book with {p.name.split(" ")[0]}</a>
        </>;
        // Portraits when the salon has staff photos; without any, a compact list (big empty frames look unfinished).
        if (data.team.length && !data.team.some((p) => p.photo_url)) return (
          <ul className="grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
            {data.team.map((p) => (
              <li key={p.id} className="flex items-start gap-4">
                <span aria-hidden className={cn(display, "grid size-14 shrink-0 place-items-center rounded-full bg-muted text-2xl text-muted-foreground")}>{p.name.charAt(0)}</span>
                <span className="grid gap-1.5 pt-1">
                  <span className={cn(named(th), "text-xl font-medium")}>{p.name}</span>
                  {about(p)}
                </span>
              </li>
            ))}
          </ul>
        );
        return data.team.length > 0 && (
          <ul className="grid grid-cols-2 gap-x-5 gap-y-10 md:grid-cols-4">
            {data.team.map((p) => (
              <li key={p.id} className="grid content-start gap-1.5">
                {p.photo_url
                  // eslint-disable-next-line @next/next/no-img-element -- staff photos are any https host or an upload
                  ? <img src={p.photo_url} alt="" loading="lazy" className="mb-1.5 aspect-[4/5] w-full rounded-lg object-cover" />
                  : <span aria-hidden className={cn(display, "mb-1.5 grid aspect-[4/5] w-full place-items-center rounded-lg bg-muted text-5xl text-muted-foreground")}>{p.name.charAt(0)}</span>}
                <span className={cn(named(th), "text-xl font-medium")}>{p.name}</span>
                {about(p)}
              </li>
            ))}
          </ul>
        );
      }
      case "gallery":
        return site.gallery.length > 0 && (
          <ul className="grid grid-cols-2 gap-2 md:grid-cols-4 md:gap-3">
            {site.gallery.map((key, i) => (
              <li key={key} className={cn(i === 0 && site.gallery.length > 2 && "col-span-2 row-span-2")}>
                {/* eslint-disable-next-line @next/next/no-img-element -- served by /api/logo */}
                <img src={imageUrl(key)} alt="" loading="lazy" className="aspect-square size-full rounded-lg object-cover" />
              </li>
            ))}
          </ul>
        );
      case "hours":
        return data.hours.length > 0 && (
          <div className="grid gap-3">
            <dl className="grid max-w-sm grid-cols-[auto_1fr] gap-x-8 gap-y-1.5">
              {WEEK.map(([d, name]) => {
                const open = data.hours.filter((h) => h.weekday === d);
                const now = d === data.weekday;
                return [
                  <dt key={`d${d}`} className={cn(now && "font-semibold")}>{name}</dt>,
                  <dd key={`h${d}`} className={cn("tabular-nums", now ? "font-semibold" : "text-muted-foreground")}>
                    {open.length ? open.map((h) => `${h.open} - ${h.close}`).join(", ") : "Closed"}
                  </dd>,
                ];
              })}
            </dl>
            {data.closures.map((c) => (
              <p key={c.date} className="text-sm text-muted-foreground">Closed {formatDate(c.date)}{c.reason ? `: ${c.reason}` : ""}</p>
            ))}
          </div>
        );
      case "location":
        // A link, not an embedded map: an embedded map sets cookies, and the footer promises none.
        return t.address && (
          <div className="grid justify-items-start gap-4">
            <p className={cn("whitespace-pre-line", !inGroup && "text-lg")}>{t.address}</p>
            <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(t.address)}`} target="_blank" rel="noopener"
              className={buttonVariants({ variant: "outline" })}>Get directions</a>
          </div>
        );
      case "contact": {
        const links = socials(t);
        return (t.phone || t.email || links.length > 0) && (
          <div className="grid justify-items-start gap-4">
            {(t.phone || t.email) && (
              <ul className="grid gap-1.5">
                {t.phone && <li><a href={`tel:${t.phone}`} className="hover:underline">{formatPhone(t.phone)}</a></li>}
                {t.email && <li><a href={`mailto:${t.email}`} className="break-all hover:underline">{t.email}</a></li>}
              </ul>
            )}
            {links.length > 0 && <SocialLinks links={links} />}
          </div>
        );
      }
      case "policy":
        return data.policy && <p className="max-w-2xl whitespace-pre-line text-muted-foreground">{data.policy}</p>;
      case "text":
        // Plain text only: never rendered as HTML.
        return s.body && <p className="max-w-2xl text-lg leading-relaxed whitespace-pre-line">{s.body}</p>;
      case "hero":
        return null; // drawn full-bleed by Hero, below
    }
  };

  const list = blocks(site, embed);
  // Highlights straight after a cover photo sit over its lower edge, as cards.
  const overlaps = (i: number) => !!site.cover && list[i - 1]?.sections[0].type === "hero" && list[i].sections[0].type === "highlights"
    && highlights(list[i].sections[0]).length > 0;
  let band = 0; // alternating backgrounds, so sections read as separate without rules between them
  return (
    <>
      {list.map((b, i) => {
        const s = b.sections[0];
        if (s.type === "hero") return (
          <Hero key={b.id} t={t} site={site} today={today} canBook={data.services.length > 0}
            // Artisan's floating header sits over a cover that opens the page.
            underNav={i === 0 && !embed && th.nav === "float"} roomBelow={overlaps(i + 1)} />
        );
        if (overlaps(i)) return (
          <section key={b.id} id={b.id} aria-label={b.label} className={cn("relative z-10 -mt-24 scroll-mt-24 md:-mt-32", th.panels && "mx-3 md:mx-6")}>
            <div className={container}><Highlights th={th} items={highlights(s)} raised /></div>
          </section>
        );
        const group = b.sections.length > 1;
        const parts = b.sections.map((x) => ({ s: x, node: render(x, group) })).filter((p) => p.node);
        if (!parts.length) return null;
        // About and services carry the page; the others get their default heading, or the owner's own.
        const heading = s.heading || (group ? b.label : s.type === "text" || s.type === "about" ? null : SECTIONS[s.type]);
        return (
          <section key={b.id} id={b.id} aria-label={heading ?? b.label}
            className={cn("scroll-mt-24 py-16 md:py-24", th.panels ? "mx-3 my-3 rounded-[calc(var(--radius)*2)] bg-card md:mx-6" : band++ % 2 === 1 && "bg-card")}>
            <div className={container}>
              {heading && <h2 className={cn(headline(th), th.caps ? "font-semibold" : "font-medium", "mb-10 text-3xl tracking-tight text-balance md:mb-14 md:text-5xl")}>{heading}</h2>}
              {group ? (
                <div className={cn("grid gap-12", parts.length === 2 ? "md:grid-cols-2" : parts.length === 3 && "md:grid-cols-3")}>
                  {parts.map((p) => (
                    <div key={p.s.type} className="grid content-start gap-4">
                      <h3 className={cn(headline(th), "text-xl font-medium")}>{p.s.heading || SECTIONS[p.s.type]}</h3>
                      {p.node}
                    </div>
                  ))}
                </div>
              ) : parts[0].node}
            </div>
          </section>
        );
      })}
    </>
  );
}

/**
 * The opening, as the template sets it. editorial: the name low on the cover photo, the tagline under it.
 * left / center: the tagline as a big slogan (the header already names the salon), on the left or centred.
 * Without a cover, the same words on a plain band. Book goes to the price list; Call us rings the salon.
 */
function Hero({ t, site, today, canBook, underNav, roomBelow }: {
  t: PageTenant; site: Site; today: string | null; canBook: boolean; underNav: boolean; roomBelow: boolean;
}) {
  const th = THEMES[site.theme];
  const cover = site.cover;
  const center = th.hero === "center";
  const slogan = th.hero !== "editorial" && site.tagline;
  const pill = th.nav === "float" && "rounded-full";
  const content = (
    <div className={cn(container, "grid gap-6", center ? "justify-items-center text-center" : "justify-items-start")}>
      <h1 className={cn(slogan ? headline(th) : named(th), "max-w-5xl text-5xl leading-[0.95] font-semibold tracking-tight text-balance sm:text-6xl md:text-8xl",
        th.caps && slogan && "md:text-[5.5rem]")}>
        {slogan || t.name}
      </h1>
      {!slogan && site.tagline && <p className={cn("max-w-2xl text-lg md:text-2xl", cover ? "text-white/85" : "text-muted-foreground")}>{site.tagline}</p>}
      <div className={cn("flex flex-wrap items-center gap-3 pt-2", center && "justify-center")}>
        {canBook && <a href="#services" className={cn(buttonVariants({ size: "lg" }), "h-12 px-7 text-base", pill)}>Book an appointment</a>}
        {t.phone && (
          <a href={`tel:${t.phone}`} className={cn(buttonVariants({ variant: "outline", size: "lg" }), "h-12 px-7 text-base", pill,
            cover && "border-white/60 bg-transparent text-white hover:bg-white/10 hover:text-white dark:border-white/60 dark:bg-transparent dark:hover:bg-white/10")}>
            Call us
          </a>
        )}
      </div>
      {today && <p className={cover ? "text-white/80" : "text-muted-foreground"}>{today}</p>}
    </div>
  );
  const frame = cn(underNav && "-mt-[4.25rem]", th.panels && "mx-3 mt-3 overflow-hidden rounded-[calc(var(--radius)*2)] md:mx-6");
  if (!cover) return (
    <section aria-label="Welcome" className={cn("bg-card", frame, underNav ? "pt-36" : "pt-20 md:pt-32", roomBelow ? "pb-40 md:pb-52" : "pb-20 md:pb-32")}>{content}</section>
  );
  // Phones: the whole photo (a wide photo behind the text would show only its middle), the words under it on black.
  // md+: the photo fills the section behind the words, under a black layer so white text reads on any photo.
  return (
    <section aria-label="Welcome" className={cn("relative isolate overflow-hidden bg-black text-white md:flex", frame,
      th.hero === "editorial" ? "md:min-h-[78svh] md:items-end" : "md:min-h-[85svh] md:items-center")}>
      <div className="relative md:absolute md:inset-0 md:-z-10">
        {/* eslint-disable-next-line @next/next/no-img-element -- served by /api/logo */}
        <img src={imageUrl(cover)} alt="" fetchPriority="high"
          className="block max-h-[70svh] w-full object-cover md:size-full md:max-h-none" />
        <div aria-hidden className="absolute inset-0 bg-black/20 md:bg-black/45" />
        {/* Phones: the photo fades into the black the words sit on. md+: the template's shading behind the words. */}
        <div aria-hidden className={cn("absolute inset-0 bg-linear-to-b from-transparent from-50% to-black md:from-0%",
          th.hero === "editorial" ? "md:bg-linear-to-t md:from-black/70 md:via-black/20 md:to-transparent"
            : center ? "md:from-black/20 md:via-transparent md:to-black/60"
              : "md:bg-linear-to-r md:from-black/60 md:via-black/20 md:to-transparent")} />
      </div>
      <div className={cn("w-full pt-6", roomBelow ? "pb-32 md:pb-52" : "pb-12 md:pb-32",
        th.hero === "editorial" ? "md:pt-40" : underNav ? "md:pt-36" : "md:pt-32")}>{content}</div>
    </section>
  );
}

/** Short reasons to choose the salon. raised: over the cover's edge, the middle of three lifted in the brand colour. */
function Highlights({ th, items, raised }: { th: Look; items: { title: string; body: string }[]; raised: boolean }) {
  const lift = raised && items.length === 3;
  return (
    <ul className={cn("grid gap-4", items.length === 2 ? "sm:grid-cols-2" : items.length === 3 ? "md:grid-cols-3" : items.length === 4 && "sm:grid-cols-2 lg:grid-cols-4")}>
      {items.map((it, i) => (
        <li key={i} className={cn("grid content-start gap-2 rounded-lg p-6 md:p-8", raised ? "bg-card shadow-panel" : "bg-background ring-1 ring-border",
          lift && i === 1 && "bg-primary text-primary-foreground md:-translate-y-6")}>
          <h3 className={cn(named(th), "text-xl font-medium md:text-2xl")}>{it.title}</h3>
          {it.body && <p className={lift && i === 1 ? "text-primary-foreground/80" : "text-muted-foreground"}>{it.body}</p>}
        </li>
      ))}
    </ul>
  );
}

function About({ text, photo }: { text: string; photo?: string }) {
  return (
    <div className={cn("grid gap-10", photo && "md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] md:items-center md:gap-16")}>
      <p className={cn(display, "max-w-3xl text-2xl leading-snug whitespace-pre-line text-pretty md:text-4xl md:leading-tight")}>{text}</p>
      {/* eslint-disable-next-line @next/next/no-img-element -- served by /api/logo */}
      {photo && <img src={imageUrl(photo)} alt="" loading="lazy" className="aspect-[4/5] w-full rounded-lg object-cover" />}
    </div>
  );
}

type Item = { id: string; name: string; description: string | null; price: string; duration: string | null; href: string };
type Group = { category: string | null; photo?: string; items: Item[] };

/**
 * Services or packages. "list" (default): the salon's price list, name and price joined by a dotted leader, each row
 * booking that service; categories side by side on wide screens. "grid": cards with a Book button. "photos": a card per
 * category, its photo (site.photos) on top with the category's name over it, its price list below.
 */
function Menu({ th, groups, layout }: { th: Look; groups: Group[]; layout?: "list" | "grid" | "photos" }) {
  if (layout === "photos") {
    return (
      <ul className="grid items-start gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {groups.map((g) => (
          <li key={g.category ?? ""} className="overflow-hidden rounded-lg bg-card shadow-panel">
            {g.photo ? (
              <div className="relative isolate aspect-[4/3]">
                {/* eslint-disable-next-line @next/next/no-img-element -- served by /api/logo */}
                <img src={imageUrl(g.photo)} alt="" loading="lazy" className="absolute inset-0 -z-10 size-full object-cover" />
                <div aria-hidden className="absolute inset-0 -z-10 bg-linear-to-t from-black/70 via-black/10 to-transparent" />
                <h3 className={cn(named(th), "absolute inset-x-5 bottom-4 text-3xl font-medium text-white")}>{g.category ?? "Services"}</h3>
              </div>
            ) : groups.some((x) => x.photo) ? (
              // Same shape as its neighbours, so a category still waiting for its photo doesn't break the row.
              <div className="flex aspect-[4/3] items-end bg-muted p-5">
                <h3 className={cn(named(th), "text-3xl font-medium")}>{g.category ?? "Services"}</h3>
              </div>
            ) : <h3 className={cn(named(th), "px-5 pt-6 text-3xl font-medium")}>{g.category ?? "Services"}</h3>}
            <ul className="px-5 pt-2 pb-3">
              {g.items.map((i) => (
                <li key={i.id} className="border-b border-border last:border-0">
                  <Link href={i.href} aria-label={`Book ${i.name}, ${i.price}`}
                    className="group grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 py-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                    <span className="font-medium group-hover:text-primary">{i.name}</span>
                    <span className="font-medium tabular-nums">{i.price}</span>
                    <span className="text-sm text-muted-foreground">{i.duration}</span>
                    <span className="text-sm font-medium text-primary group-hover:underline">Book</span>
                  </Link>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    );
  }
  if (layout === "grid") {
    return (
      <div className="grid gap-12">
        {groups.map((g) => (
          <div key={g.category ?? ""} className="grid gap-5">
            {g.category && <h3 className={cn(named(th), "text-2xl font-medium")}>{g.category}</h3>}
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {g.items.map((i) => (
                <li key={i.id} className="grid content-between gap-5 rounded-lg bg-card p-5 shadow-panel">
                  <div className="grid gap-1">
                    <span className={cn(display, "text-xl font-medium")}>{i.name}</span>
                    <span className="text-muted-foreground">{[i.price, i.duration].filter(Boolean).join(", ")}</span>
                    {i.description && <span className="line-clamp-3 text-sm text-muted-foreground">{i.description}</span>}
                  </div>
                  <Link href={i.href} className={cn(buttonVariants(), "w-full")} aria-label={`Book ${i.name}`}>Book</Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className={cn(groups.length > 1 && "gap-x-16 md:columns-2")}>
      {groups.map((g) => (
        <div key={g.category ?? ""} className="mb-12 break-inside-avoid last:mb-0">
          {g.category && <h3 className={cn(named(th), "mb-2 text-2xl font-medium")}>{g.category}</h3>}
          <ul>
            {g.items.map((i) => (
              <li key={i.id}>
                <Link href={i.href} aria-label={`Book ${i.name}, ${i.price}`}
                  className="group grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 border-b border-border py-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                  <span className="flex min-w-0 items-baseline gap-3">
                    <span className="text-lg font-medium group-hover:text-primary">{i.name}</span>
                    <span aria-hidden className="mb-1.5 min-w-8 flex-1 border-b-2 border-dotted border-foreground/25" />
                  </span>
                  <span className="text-lg font-medium tabular-nums">{i.price}</span>
                  <span className="text-sm text-muted-foreground">
                    {i.duration}{i.duration && i.description && <br />}{i.description}
                  </span>
                  <span className="self-start text-sm font-medium text-primary group-hover:underline">Book</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
