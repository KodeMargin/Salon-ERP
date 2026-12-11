// The salon's website, with no server imports: the public page renders it on the server, and the editor's live
// preview (/[slug]/preview) renders it in the browser as the owner edits.
import { ArrowRight, ArrowUpRight, CalendarOff, Clock, Globe, Mail, MapPin, Phone, ShieldCheck } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { buttonVariants } from "@/components/ui/button";
import { formatPhone } from "@/lib/country";
import { WEEK, formatDate, formatDuration, formatExperience, formatPrice } from "@/lib/format";
import { imageUrl, pageStyle, SECTIONS, THEMES, type Section, type Site } from "@/lib/site";
import { cn } from "@/lib/utils";
import type { PublicTenant } from "./data";
import { MobileNav } from "./mobile-nav";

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

const container = "mx-auto w-full max-w-6xl px-4 sm:px-6 md:px-8";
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
    className: cn(THEMES[site.theme].dark && "dark", "flex flex-1 flex-col overflow-x-clip bg-background text-foreground"),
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
  if (kind === "website") return <Globe aria-hidden className="size-4" />;
  return (
    <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.85} strokeLinecap="round" strokeLinejoin="round" className="size-4">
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
            className="grid size-10 place-items-center rounded-full bg-background/60 text-muted-foreground ring-1 ring-border transition-colors hover:bg-primary hover:text-primary-foreground hover:ring-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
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
  const items = navItems(site, t);
  const brand = (
    <Link href={home} className="mr-auto flex min-w-0 items-center gap-2.5 sm:gap-3">
      {/* eslint-disable-next-line @next/next/no-img-element -- an upload or any https host, set per salon */}
      {t.logo_url && <img src={t.logo_url} alt="" width={36} height={36} className="size-8 shrink-0 rounded-full object-cover ring-1 ring-foreground/10 sm:size-9" />}
      <span className={cn(headline(th), "truncate text-base font-semibold tracking-tight sm:text-xl")}>{t.name}</span>
    </Link>
  );
  const nav = (
    <nav aria-label="Sections" className="hidden items-center gap-1 text-sm text-muted-foreground lg:flex">
      {items.map((n) => (
        <a key={n.id} href={`${home}#${n.id}`}
          className="rounded-full px-3 py-1.5 whitespace-nowrap transition-colors hover:bg-muted/70 hover:text-foreground">
          {n.label}
        </a>
      ))}
    </nav>
  );
  return (
    <div style={theme.style} className={cn(theme.className, className)}>
      {th.nav === "float" ? (
        // Artisan: a pill that floats over the cover (SalonPage pulls a leading cover up under it) and stays on scroll.
        <header className="sticky top-0 z-30 h-[4.25rem] px-3 pt-3 md:px-6">
          <div className="mx-auto flex h-14 max-w-6xl items-center gap-2 rounded-full bg-background/90 pr-2 pl-3 shadow-raised ring-1 ring-foreground/10 backdrop-blur-md sm:gap-4 md:pl-5 lg:gap-5">
            {brand}
            {nav}
            <a href={`${home}#services`} className={cn(buttonVariants({ size: "lg" }), "h-9 shrink-0 rounded-full px-4 text-sm whitespace-nowrap sm:h-10 sm:px-5")}>Book now</a>
            <MobileNav items={items} home={home} floating />
          </div>
        </header>
      ) : (
        <header className="sticky top-0 z-30 border-t-4 border-t-primary border-b border-b-border/80 bg-background/95 backdrop-blur-md">
          <div className={cn(container, "flex h-16 items-center gap-2 sm:gap-4 lg:gap-5")}>
            {brand}
            {nav}
            <a href={`${home}#services`} className={cn(buttonVariants({ size: "lg" }), "h-9 shrink-0 px-3.5 text-sm whitespace-nowrap sm:h-10 sm:px-4")}>Book now</a>
            <MobileNav items={items} home={home} floating={false} />
          </div>
        </header>
      )}

      <main className="flex-1">{children}</main>

      <footer className="border-t border-border bg-card text-sm">
        <div className={cn(container, "grid gap-8 py-12 sm:grid-cols-2 sm:py-14 md:grid-cols-[2fr_1fr_1fr] md:gap-10 md:py-16")}>
          <div className="grid content-start gap-3">
            <div className="flex items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element -- an upload or any https host, set per salon */}
              {t.logo_url && <img src={t.logo_url} alt="" width={36} height={36} className="size-9 shrink-0 rounded-full object-cover ring-1 ring-foreground/10" />}
              <p className={cn(headline(th), "text-2xl font-semibold tracking-tight")}>{t.name}</p>
            </div>
            {t.address && (
              <p className="flex max-w-xs items-start gap-2 whitespace-pre-line text-muted-foreground">
                <MapPin aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground/75" />
                <span>{t.address}</span>
              </p>
            )}
          </div>
          {(t.phone || t.email) && (
            <div className="grid content-start gap-3">
              <h2 className="font-medium text-foreground">Contact</h2>
              <ul className="grid gap-2">
                {t.phone && (
                  <li>
                    <a href={`tel:${t.phone}`} className="inline-flex items-center gap-2 text-muted-foreground transition-colors hover:text-foreground">
                      <Phone aria-hidden className="size-4 shrink-0 text-muted-foreground/75" />
                      <span>{formatPhone(t.phone)}</span>
                    </a>
                  </li>
                )}
                {t.email && (
                  <li>
                    <a href={`mailto:${t.email}`} className="inline-flex items-center gap-2 break-all text-muted-foreground transition-colors hover:text-foreground">
                      <Mail aria-hidden className="size-4 shrink-0 text-muted-foreground/75" />
                      <span>{t.email}</span>
                    </a>
                  </li>
                )}
              </ul>
            </div>
          )}
          {links.length > 0 && (
            <div className="grid content-start gap-3">
              <h2 className="font-medium text-foreground">Follow</h2>
              <SocialLinks links={links} />
            </div>
          )}
        </div>
        <div className={cn(container, "flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-border/80 py-6 text-xs text-muted-foreground")}>
          <div className="flex flex-wrap gap-x-5 gap-y-1">
            <Link href="/privacy" className="transition-colors hover:text-foreground hover:underline">Privacy</Link>
            <Link href="/terms" className="transition-colors hover:text-foreground hover:underline">Terms</Link>
            {/* 1.84 cookie notice: true while public pages set no cookies (the auth proxy only runs on /app and /admin) */}
            <span>No cookies or tracking on this page</span>
          </div>
          <span>Booking by Aura</span>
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
  const openToday = !data.closedToday && data.hours.some((h) => h.weekday === data.weekday);
  const today = data.closedToday ? "Closed today"
    : openToday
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
        if (!data.services.length) return <p className="rounded-2xl border border-border/70 bg-muted/40 p-6 text-base text-muted-foreground">Services you can book online will appear here.</p>;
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
        const about = (p: Staff) => <>
          {(p.level || p.experience_years != null) && (
            <span className="text-sm text-muted-foreground">{[p.level, formatExperience(p.experience_years)].filter(Boolean).join(" · ")}</span>
          )}
          {p.does.length > 0 && (
            <span className="flex flex-wrap gap-1.5 pt-0.5">
              {p.does.slice(0, 4).map((d) => (
                <span key={d} className="rounded-full bg-muted px-2.5 py-0.5 text-xs text-muted-foreground">{d}</span>
              ))}
            </span>
          )}
          {p.bio && <span className="line-clamp-3 pt-0.5 text-sm leading-relaxed text-muted-foreground">{p.bio}</span>}
          <a href={`${base}/book?with=${p.id}`}
            className="group/cta mt-1 inline-flex w-fit items-center gap-1.5 text-sm font-medium text-primary underline-offset-4 hover:underline">
            <span>Book with {p.name.split(" ")[0]}</span>
            <ArrowRight aria-hidden className="size-3.5 transition-transform group-hover/cta:translate-x-0.5" />
          </a>
        </>;
        // Portraits when the salon has staff photos; without any, a compact list (big empty frames look unfinished).
        if (data.team.length && !data.team.some((p) => p.photo_url)) return (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {data.team.map((p) => (
              <li key={p.id} className="flex items-start gap-4 rounded-2xl border border-border/70 bg-background/60 p-5 shadow-panel">
                <span aria-hidden className={cn(display, "grid size-14 shrink-0 place-items-center rounded-full bg-muted text-2xl font-medium text-muted-foreground")}>{p.name.charAt(0)}</span>
                <span className="grid min-w-0 gap-1.5">
                  <span className={cn(named(th), "text-xl font-medium")}>{p.name}</span>
                  {about(p)}
                </span>
              </li>
            ))}
          </ul>
        );
        return data.team.length > 0 && (
          <ul className="grid grid-cols-1 gap-x-5 gap-y-8 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 lg:gap-x-6 lg:gap-y-10">
            {data.team.map((p) => (
              <li key={p.id} className="group grid content-start gap-2">
                <div className="mb-1 aspect-[4/5] w-full overflow-hidden rounded-2xl bg-muted ring-1 ring-border/60">
                  {p.photo_url
                    // eslint-disable-next-line @next/next/no-img-element -- staff photos are any https host or an upload
                    ? <img src={p.photo_url} alt="" loading="lazy" className="size-full object-cover transition-transform duration-500 group-hover:scale-[1.03]" />
                    : <span aria-hidden className={cn(display, "grid size-full place-items-center text-5xl text-muted-foreground")}>{p.name.charAt(0)}</span>}
                </div>
                <span className={cn(named(th), "text-xl font-medium")}>{p.name}</span>
                {about(p)}
              </li>
            ))}
          </ul>
        );
      }
      case "gallery":
        return site.gallery.length > 0 && (
          <ul className="grid grid-cols-2 gap-2.5 md:grid-cols-4 md:gap-3.5">
            {site.gallery.map((key, i) => (
              <li key={key} className={cn("overflow-hidden rounded-2xl bg-muted ring-1 ring-border/50", i === 0 && site.gallery.length > 2 && "col-span-2 row-span-2")}>
                {/* eslint-disable-next-line @next/next/no-img-element -- served by /api/logo */}
                <img src={imageUrl(key)} alt="" loading="lazy" className="aspect-square size-full object-cover transition-transform duration-500 hover:scale-[1.03]" />
              </li>
            ))}
          </ul>
        );
      case "hours":
        return data.hours.length > 0 && (
          <div className="grid gap-4">
            <dl className="grid max-w-sm divide-y divide-border/60 text-sm sm:text-base">
              {WEEK.map(([d, name]) => {
                const open = data.hours.filter((h) => h.weekday === d);
                const now = d === data.weekday;
                return (
                  <div key={d} className={cn("flex items-center justify-between gap-4 py-2 first:pt-0 last:pb-0", now && "font-semibold text-foreground")}>
                    <dt className="flex items-center gap-2">
                      <span>{name}</span>
                      {now && <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">Today</span>}
                    </dt>
                    <dd className={cn("text-right tabular-nums", !now && "text-muted-foreground")}>
                      {open.length ? open.map((h) => `${h.open} - ${h.close}`).join(", ") : "Closed"}
                    </dd>
                  </div>
                );
              })}
            </dl>
            {data.closures.length > 0 && (
              <div className="grid gap-1.5 rounded-xl border border-border/70 bg-muted/40 p-3 text-sm text-muted-foreground">
                {data.closures.map((c) => (
                  <p key={c.date} className="flex items-start gap-2">
                    <CalendarOff aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground/80" />
                    <span>Closed {formatDate(c.date)}{c.reason ? `: ${c.reason}` : ""}</span>
                  </p>
                ))}
              </div>
            )}
          </div>
        );
      case "location":
        // A link, not an embedded map: an embedded map sets cookies, and the footer promises none.
        return t.address && (
          <div className="grid justify-items-start gap-4">
            <p className={cn("flex items-start gap-2.5 whitespace-pre-line", !inGroup ? "text-lg" : "text-base text-muted-foreground")}>
              <MapPin aria-hidden className="mt-1 size-4 shrink-0 text-primary" />
              <span>{t.address}</span>
            </p>
            <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(t.address)}`} target="_blank" rel="noopener"
              className={cn(buttonVariants({ variant: "outline" }), "gap-1.5")}>
              <span>Get directions</span>
              <ArrowUpRight aria-hidden className="size-4" />
            </a>
          </div>
        );
      case "contact": {
        const links = socials(t);
        return (t.phone || t.email || links.length > 0) && (
          <div className="grid justify-items-start gap-4">
            {(t.phone || t.email) && (
              <ul className="grid gap-2.5">
                {t.phone && (
                  <li>
                    <a href={`tel:${t.phone}`} className="inline-flex items-center gap-2.5 text-muted-foreground transition-colors hover:text-foreground">
                      <Phone aria-hidden className="size-4 shrink-0 text-primary" />
                      <span>{formatPhone(t.phone)}</span>
                    </a>
                  </li>
                )}
                {t.email && (
                  <li>
                    <a href={`mailto:${t.email}`} className="inline-flex items-center gap-2.5 break-all text-muted-foreground transition-colors hover:text-foreground">
                      <Mail aria-hidden className="size-4 shrink-0 text-primary" />
                      <span>{t.email}</span>
                    </a>
                  </li>
                )}
              </ul>
            )}
            {links.length > 0 && <SocialLinks links={links} />}
          </div>
        );
      }
      case "policy":
        return data.policy && (
          <div className="max-w-3xl rounded-2xl border border-border/70 bg-background/60 p-6 sm:p-8">
            <div className="mb-3 flex items-center gap-2 text-sm font-medium text-foreground">
              <ShieldCheck aria-hidden className="size-4 text-primary" />
              <span>Cancellation &amp; booking terms</span>
            </div>
            <p className="leading-relaxed whitespace-pre-line text-muted-foreground">{data.policy}</p>
          </div>
        );
      case "text":
        // Plain text only: never rendered as HTML.
        return s.body && <p className="max-w-2xl text-base leading-relaxed whitespace-pre-line text-muted-foreground sm:text-lg">{s.body}</p>;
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
          <Hero key={b.id} t={t} site={site} today={today} openToday={openToday} canBook={data.services.length > 0}
            // Artisan's floating header sits over a cover that opens the page.
            underNav={i === 0 && !embed && th.nav === "float"} roomBelow={overlaps(i + 1)} />
        );
        if (overlaps(i)) return (
          <section key={b.id} id={b.id} aria-label={b.label} className={cn("relative z-10 -mt-16 scroll-mt-24 sm:-mt-24 md:-mt-32", th.panels && "mx-3 md:mx-6")}>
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
            className={cn("scroll-mt-24 py-14 sm:py-18 md:py-24", th.panels ? "mx-3 my-3 rounded-[calc(var(--radius)*2)] bg-card shadow-panel md:mx-6" : band++ % 2 === 1 && "bg-card")}>
            <div className={container}>
              {heading && <h2 className={cn(headline(th), th.caps ? "font-semibold" : "font-medium", "mb-8 text-2xl tracking-tight text-balance sm:mb-10 sm:text-3xl md:mb-14 md:text-5xl")}>{heading}</h2>}
              {group ? (
                <div className={cn("grid gap-8 sm:gap-10 lg:gap-12", parts.length === 2 ? "md:grid-cols-2" : parts.length === 3 && "sm:grid-cols-2 lg:grid-cols-3")}>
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
function Hero({ t, site, today, openToday, canBook, underNav, roomBelow }: {
  t: PageTenant; site: Site; today: string | null; openToday: boolean; canBook: boolean; underNav: boolean; roomBelow: boolean;
}) {
  const th = THEMES[site.theme];
  const cover = site.cover;
  const center = th.hero === "center";
  const slogan = th.hero !== "editorial" && site.tagline;
  const pill = th.nav === "float" && "rounded-full";
  const content = (
    <div className={cn(container, "grid gap-5 sm:gap-6", center ? "justify-items-center text-center" : "justify-items-start")}>
      {today && (
        <p className={cn(
          "inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-medium sm:text-sm",
          cover
            ? "border border-white/15 bg-black/30 text-white/90 backdrop-blur-md"
            : "border border-border bg-background/80 text-muted-foreground",
        )}>
          <span aria-hidden className={cn("size-2 rounded-full", openToday ? "bg-emerald-400" : cover ? "bg-white/40" : "bg-muted-foreground/40")} />
          <span>{today}</span>
        </p>
      )}
      <h1 className={cn(slogan ? headline(th) : named(th), "max-w-5xl break-words text-4xl leading-[1.02] font-semibold tracking-tight text-balance sm:text-6xl lg:text-7xl xl:text-8xl",
        th.caps && slogan && "lg:text-[4.75rem] xl:text-[5.5rem]")}>
        {slogan || t.name}
      </h1>
      {!slogan && site.tagline && <p className={cn("max-w-2xl text-base leading-relaxed sm:text-lg md:text-2xl", cover ? "text-white/85" : "text-muted-foreground")}>{site.tagline}</p>}
      <div className={cn("flex flex-wrap items-center gap-3 pt-1 sm:pt-2", center && "justify-center")}>
        {canBook && (
          <a href="#services" className={cn(buttonVariants({ size: "lg" }), "group h-12 gap-2 px-6 text-sm font-medium shadow-panel sm:px-7 sm:text-base", pill)}>
            <span>Book an appointment</span>
            <ArrowRight aria-hidden className="size-4 transition-transform group-hover:translate-x-0.5" />
          </a>
        )}
        {t.phone && (
          <a href={`tel:${t.phone}`} className={cn(buttonVariants({ variant: "outline", size: "lg" }), "h-12 gap-2 px-5 text-sm font-medium sm:px-6 sm:text-base", pill,
            cover && "border-white/40 bg-white/10 text-white backdrop-blur-sm hover:border-white/70 hover:bg-white/20 hover:text-white dark:border-white/40 dark:bg-white/10 dark:hover:bg-white/20")}>
            <Phone aria-hidden className="size-4" />
            <span>Call us</span>
          </a>
        )}
      </div>
    </div>
  );
  const frame = cn(underNav && "-mt-[4.25rem]", th.panels && "mx-3 mt-3 overflow-hidden rounded-[calc(var(--radius)*2)] shadow-panel md:mx-6");
  if (!cover) return (
    <section aria-label="Welcome" className={cn("border-b border-border/60 bg-card", frame, underNav ? "pt-24 sm:pt-32" : "pt-14 sm:pt-20 md:pt-28", roomBelow ? "pb-28 sm:pb-40 md:pb-52" : "pb-14 sm:pb-20 md:pb-28")}>{content}</section>
  );
  // Full-screen hero on every viewport: fills 100svh under a floating header, or the remaining viewport below a bar header.
  const height = underNav
    ? "min-h-svh"
    : th.panels
      ? "min-h-[calc(100svh-5.8125rem)]"
      : "min-h-[calc(100svh-4.3125rem)]";
  return (
    <section aria-label="Welcome" className={cn("relative isolate flex overflow-hidden bg-black text-white", frame, height,
      th.hero === "editorial" ? "items-end" : "items-center")}>
      <div className="absolute inset-0 -z-10">
        {/* eslint-disable-next-line @next/next/no-img-element -- served by /api/logo */}
        <img src={imageUrl(cover)} alt="" fetchPriority="high" className="size-full object-cover object-center" />
        <div aria-hidden className={cn("absolute inset-0", th.hero === "editorial" ? "bg-black/30" : "bg-black/35")} />
        <div aria-hidden className={cn("absolute inset-0",
          th.hero === "editorial" ? "bg-linear-to-t from-black/80 via-black/30 to-black/10"
            : center ? "bg-linear-to-b from-black/35 via-black/15 to-black/65"
              : "bg-linear-to-r from-black/75 via-black/35 to-black/10")} />
      </div>
      <div className={cn("w-full",
        th.hero === "editorial" ? "pt-20 sm:pt-28 md:pt-40" : underNav ? "pt-24 sm:pt-28 md:pt-36" : "pt-14 sm:pt-20 md:pt-24",
        roomBelow ? "pb-28 sm:pb-36 md:pb-48" : th.hero === "editorial" ? "pb-12 sm:pb-16 md:pb-24" : "pb-14 sm:pb-20 md:pb-28")}>
        {content}
      </div>
    </section>
  );
}

/** Short reasons to choose the salon. raised: over the cover's edge, the middle of three lifted in the brand colour. */
function Highlights({ th, items, raised }: { th: Look; items: { title: string; body: string }[]; raised: boolean }) {
  const lift = raised && items.length === 3;
  return (
    <ul className={cn("grid gap-4", items.length === 2 ? "sm:grid-cols-2" : items.length === 3 ? "md:grid-cols-3" : items.length === 4 && "sm:grid-cols-2 lg:grid-cols-4")}>
      {items.map((it, i) => (
        <li key={i} className={cn("grid content-start gap-2.5 rounded-2xl p-6 md:p-8",
          raised ? "bg-card shadow-raised ring-1 ring-border/50" : "bg-background ring-1 ring-border/80",
          lift && i === 1 && "bg-primary text-primary-foreground ring-primary/20 md:-translate-y-6")}>
          <h3 className={cn(named(th), "text-xl font-medium md:text-2xl")}>{it.title}</h3>
          {it.body && <p className={cn("leading-relaxed", lift && i === 1 ? "text-primary-foreground/85" : "text-muted-foreground")}>{it.body}</p>}
        </li>
      ))}
    </ul>
  );
}

function About({ text, photo }: { text: string; photo?: string }) {
  return (
    <div className={cn("grid gap-8 md:gap-10", photo && "md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] md:items-center lg:gap-16")}>
      <p className={cn(display, "max-w-3xl text-xl leading-relaxed whitespace-pre-line text-pretty sm:text-2xl sm:leading-snug md:text-4xl md:leading-tight")}>{text}</p>
      {photo && (
        <div className="overflow-hidden rounded-2xl bg-muted ring-1 ring-border/50">
          {/* eslint-disable-next-line @next/next/no-img-element -- served by /api/logo */}
          <img src={imageUrl(photo)} alt="" loading="lazy" className="aspect-[4/3] w-full object-cover sm:aspect-[16/10] md:aspect-[4/5]" />
        </div>
      )}
    </div>
  );
}

type Item = { id: string; name: string; description: string | null; price: string; duration: string | null; href: string };
type Group = { category: string | null; photo?: string; items: Item[] };

/**
 * Services or packages. "list" (default): the salon's price list, each row booking that service; categories side by side
 * on wide screens. "grid": cards with a Book button. "photos": a card per category, its photo (site.photos) on top with
 * the category's name over it, its price list below.
 */
function Menu({ th, groups, layout }: { th: Look; groups: Group[]; layout?: "list" | "grid" | "photos" }) {
  if (layout === "photos") {
    return (
      <ul className="grid items-start gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {groups.map((g) => (
          <li key={g.category ?? ""} className="group/card overflow-hidden rounded-2xl border border-border/60 bg-card shadow-panel transition-shadow hover:shadow-raised">
            {g.photo ? (
              <div className="relative isolate aspect-[4/3] overflow-hidden">
                {/* eslint-disable-next-line @next/next/no-img-element -- served by /api/logo */}
                <img src={imageUrl(g.photo)} alt="" loading="lazy" className="absolute inset-0 -z-10 size-full object-cover transition-transform duration-500 group-hover/card:scale-[1.03]" />
                <div aria-hidden className="absolute inset-0 -z-10 bg-linear-to-t from-black/80 via-black/20 to-transparent" />
                <div className="absolute inset-x-5 bottom-4 flex items-end justify-between gap-2">
                  <h3 className={cn(named(th), "text-2xl font-medium text-white sm:text-3xl")}>{g.category ?? "Services"}</h3>
                  <span className="shrink-0 rounded-full bg-black/40 px-2.5 py-0.5 text-xs font-medium text-white/90 tabular-nums backdrop-blur-sm">
                    {g.items.length}
                  </span>
                </div>
              </div>
            ) : groups.some((x) => x.photo) ? (
              // Same shape as its neighbours, so a category still waiting for its photo doesn't break the row.
              <div className="flex aspect-[4/3] items-end justify-between gap-2 bg-muted p-5">
                <h3 className={cn(named(th), "text-2xl font-medium sm:text-3xl")}>{g.category ?? "Services"}</h3>
                <span className="shrink-0 text-xs font-medium text-muted-foreground tabular-nums">{g.items.length}</span>
              </div>
            ) : (
              <div className="flex items-baseline justify-between gap-2 px-5 pt-6">
                <h3 className={cn(named(th), "text-2xl font-medium sm:text-3xl")}>{g.category ?? "Services"}</h3>
                <span className="shrink-0 text-xs font-medium text-muted-foreground tabular-nums">{g.items.length}</span>
              </div>
            )}
            <ul className="divide-y divide-border/70 px-3 py-2 sm:px-4">
              {g.items.map((i) => (
                <li key={i.id}>
                  <Link href={i.href} aria-label={`Book ${i.name}, ${i.price}`}
                    className="group flex items-center justify-between gap-3 rounded-xl px-2 py-3 transition-colors hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                    <span className="grid min-w-0 gap-0.5">
                      <span className="break-words font-medium transition-colors group-hover:text-primary">{i.name}</span>
                      {i.duration && (
                        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                          <Clock aria-hidden className="size-3" />
                          <span>{i.duration}</span>
                        </span>
                      )}
                    </span>
                    <span className="flex shrink-0 items-center gap-2.5">
                      <span className="font-medium tabular-nums">{i.price}</span>
                      <span className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary transition-colors group-hover:bg-primary group-hover:text-primary-foreground">Book</span>
                    </span>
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
            {g.category && (
              <div className="flex items-baseline justify-between gap-3 border-b border-border/70 pb-3">
                <h3 className={cn(named(th), "text-2xl font-medium")}>{g.category}</h3>
                <span className="text-xs font-medium text-muted-foreground tabular-nums">{g.items.length} {g.items.length === 1 ? "service" : "services"}</span>
              </div>
            )}
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {g.items.map((i) => (
                <li key={i.id} className="group grid content-between gap-5 rounded-2xl border border-border/70 bg-card p-5 shadow-panel transition-all hover:border-primary/40 hover:shadow-raised sm:p-6">
                  <div className="grid gap-2">
                    <div className="flex items-start justify-between gap-3">
                      <span className={cn(display, "text-xl font-medium leading-snug")}>{i.name}</span>
                      <span className="shrink-0 text-lg font-semibold tabular-nums">{i.price}</span>
                    </div>
                    {i.duration && (
                      <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-muted px-2.5 py-0.5 text-xs text-muted-foreground">
                        <Clock aria-hidden className="size-3" />
                        <span>{i.duration}</span>
                      </span>
                    )}
                    {i.description && <span className="line-clamp-3 text-sm leading-relaxed text-muted-foreground">{i.description}</span>}
                  </div>
                  <Link href={i.href} className={cn(buttonVariants(), "w-full gap-1.5")} aria-label={`Book ${i.name}`}>
                    <span>Book</span>
                    <ArrowRight aria-hidden className="size-4 transition-transform group-hover:translate-x-0.5" />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className={cn("grid gap-10", groups.length > 1 && "lg:grid-cols-2 lg:gap-x-14 lg:gap-y-12")}>
      {groups.map((g) => (
        <div key={g.category ?? ""} className="grid content-start gap-2">
          {g.category && (
            <div className="mb-1 flex items-baseline justify-between gap-3 border-b border-border pb-3">
              <h3 className={cn(named(th), "text-xl font-medium sm:text-2xl")}>{g.category}</h3>
              <span className="text-xs font-medium text-muted-foreground tabular-nums">{g.items.length}</span>
            </div>
          )}
          <ul className="divide-y divide-border/70">
            {g.items.map((i) => (
              <li key={i.id}>
                <Link href={i.href} aria-label={`Book ${i.name}, ${i.price}`}
                  className="group -mx-3 flex items-start justify-between gap-4 rounded-xl px-3 py-4 transition-colors hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                  <span className="grid min-w-0 gap-1">
                    <span className="break-words text-base font-medium transition-colors group-hover:text-primary sm:text-lg">{i.name}</span>
                    {i.duration && (
                      <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground sm:text-sm">
                        <Clock aria-hidden className="size-3.5 shrink-0" />
                        <span>{i.duration}</span>
                      </span>
                    )}
                    {i.description && <span className="line-clamp-2 text-sm leading-relaxed text-muted-foreground">{i.description}</span>}
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-2 pt-0.5">
                    <span className="text-base font-semibold tabular-nums sm:text-lg">{i.price}</span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-3 py-1 text-xs font-medium text-primary transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
                      <span>Book</span>
                      <ArrowRight aria-hidden className="size-3" />
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
