"use client";

import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ActionForm, Field } from "@/components/action-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { MAX_HIGHLIGHTS, MAX_TEXT_SECTIONS, SECTIONS, THEMES, type Section, type Site, type ThemeName } from "@/lib/site";
import { SPLIT } from "@/components/page-header";
import { cn } from "@/lib/utils";
import { PREVIEW_READY, PREVIEW_UPDATE } from "@/app/[slug]/preview/live";
import { saveSite } from "./actions";

const HINTS: Partial<Record<Section["type"], string>> = {
  hero: "Your cover photo across the full width, with your tagline, a Book button and a Call button.",
  highlights: "Three or four short reasons to choose you. Right after the cover, they sit over its lower edge.",
  about: "Your About text (Settings → Profile).",
  contact: "Address, phone, email and social links (Settings → Profile).",
  services: "Always shown: booking starts here. Order them on the Services page.",
  packages: "Your bundles of services.",
  team: "Stylists who take bookings, with their photo and bio.",
  gallery: "The photos you add above.",
  hours: "Your opening hours, and closures in the next 30 days.",
  location: "Your address with a Get directions link.",
  policy: "Your cancellation policy and booking terms (Booking rules).",
};

const LAYOUTS = [["list", "Price list"], ["grid", "Cards"], ["photos", "Photo cards"]] as const;

/**
 * Template, colour and the page's sections beside a live preview. Every edit is posted to the preview frame
 * (/[slug]/preview), which re-renders at once; nothing is saved until Save page. Photos (`photos`, server-rendered)
 * save on upload and come back in `site`, so the preview shows them too. Refreshing the page drops unsaved edits.
 */
export function SiteEditor({ site, brandColor, slug, photos }: { site: Site; brandColor: string; slug: string; photos: ReactNode }) {
  const [theme, setTheme] = useState<ThemeName>(site.theme);
  const [tagline, setTagline] = useState(site.tagline);
  const [sections, setSections] = useState(site.sections);
  const [color, setColor] = useState(brandColor);
  const [wide, setWide] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);

  // Posted on every edit and photo change, and again whenever the preview (re)loads and asks for the form.
  const message = JSON.stringify({ type: PREVIEW_UPDATE, site: { ...site, theme, tagline, sections }, brandColor: color });
  useEffect(() => {
    const send = () => frame.current?.contentWindow?.postMessage(JSON.parse(message), location.origin);
    send();
    const onMessage = (e: MessageEvent) => {
      if (e.origin === location.origin && e.source === frame.current?.contentWindow && e.data?.type === PREVIEW_READY) send();
    };
    addEventListener("message", onMessage);
    return () => removeEventListener("message", onMessage);
  }, [message]);

  const texts = sections.filter((s) => s.type === "text").length;
  const update = (i: number, patch: Partial<Section>) => setSections((ss) => ss.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  // A template brings its own colour and services layout; both stay editable, and the salon's own colour is one click back.
  const pickTheme = (name: ThemeName) => {
    setTheme(name);
    setColor(THEMES[name].color);
    setSections((ss) => ss.map((s) => (s.type === "services" ? { ...s, layout: THEMES[name].menu } : s)));
  };
  const move = (i: number, by: -1 | 1) => setSections((ss) => {
    const next = [...ss];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    return next;
  });

  return (
    <div className={cn("grid gap-8 lg:grid-cols-2", SPLIT)}>
    <div className="grid content-start gap-8 lg:pr-3">
    {photos}
    <ActionForm action={saveSite} submit="Save page">
      <input type="hidden" name="site" value={JSON.stringify({ theme, tagline, sections })} />

      <fieldset className="grid gap-2">
        <legend className="mb-2 text-sm font-medium">Template</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {(Object.entries(THEMES) as [ThemeName, (typeof THEMES)[ThemeName]][]).map(([name, th]) => {
            const v = th.vars as Record<string, string>;
            return (
              <label key={name} style={{ background: v["--background"] ?? "#f5f1ef", color: v["--foreground"] ?? "#140f10" }}
                className="grid cursor-pointer content-start gap-1 rounded-xl p-3 ring-1 ring-foreground/10 has-checked:ring-2 has-checked:ring-primary has-focus-visible:ring-3">
                <input type="radio" name="themePick" value={name} checked={theme === name} onChange={() => pickTheme(name)} className="sr-only" />
                <span className="flex items-center gap-2">
                  <span aria-hidden className="size-3 shrink-0 rounded-full" style={{ background: th.color }} />
                  <span style={{ fontFamily: th.display, fontVariationSettings: v["--display-axes"] }} className={cn("text-lg font-semibold", th.caps && "uppercase")}>{th.label}</span>
                </span>
                <span className="text-xs opacity-75">{th.hint}</span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <div className="flex flex-wrap items-end gap-3">
        <Field label="Colour (buttons and accents)" name="brandColor" type="color" value={color} onChange={(e) => setColor(e.target.value)} className="w-16 p-1" />
        {color !== brandColor && (
          <Button type="button" variant="outline" onClick={() => setColor(brandColor)}>
            <span aria-hidden className="size-3 rounded-full" style={{ background: brandColor }} />Use your saved colour
          </Button>
        )}
      </div>

      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-medium">Sections</legend>
        <p className="text-sm text-muted-foreground">Tick what shows on your page and order it with the arrows. A section with nothing in it yet (no photos, say) stays hidden.</p>
        <ol className="grid gap-2">
          {sections.map((s, i) => {
            const name = s.type === "text" ? s.heading || "Text section" : SECTIONS[s.type];
            const on = s.visible || s.type === "services";
            return (
              <li key={s.type === "text" ? `text-${i}` : s.type} className={cn("grid gap-2 rounded-xl p-3", on ? "bg-muted/60" : "bg-muted/25")}>
                <div className="flex items-center gap-1">
                  <label className="mr-auto flex items-center gap-2">
                    <input type="checkbox" checked={on} disabled={s.type === "services"} onChange={(e) => {
                        update(i, { visible: e.target.checked });
                        // A cover opens the page: turning it on moves it to the top, and highlights go right under it
                        // (the arrows can still move them).
                        if (s.type === "hero" && e.target.checked) setSections((ss) => [ss[i], ...ss.filter((_, j) => j !== i)]);
                        if (s.type === "highlights" && e.target.checked) setSections((ss) => {
                          const rest = ss.filter((_, j) => j !== i);
                          const at = rest[0]?.type === "hero" ? 1 : 0;
                          return [...rest.slice(0, at), { ...ss[i], visible: true, items: ss[i].items?.length ? ss[i].items : [{ title: "", body: "" }] }, ...rest.slice(at)];
                        });
                      }}
                      className="size-4 accent-primary" />
                    <span className={cn("font-medium", !on && "text-muted-foreground")}>{name}</span>
                  </label>
                  <Button type="button" variant="ghost" size="icon-sm" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move ${name} up`}><ArrowUp /></Button>
                  <Button type="button" variant="ghost" size="icon-sm" disabled={i === sections.length - 1} onClick={() => move(i, 1)} aria-label={`Move ${name} down`}><ArrowDown /></Button>
                  {s.type === "text" && (
                    <Button type="button" variant="ghost" size="icon-sm" onClick={() => setSections((ss) => ss.filter((_, j) => j !== i))} aria-label={`Remove ${name}`}><Trash2 /></Button>
                  )}
                </div>
                {HINTS[s.type] && <p className="text-xs text-muted-foreground">{HINTS[s.type]}</p>}
                {on && s.type === "hero" && (
                  <Input value={tagline} onChange={(e) => setTagline(e.target.value)} maxLength={120} aria-label="Tagline"
                    placeholder="Tagline, e.g. Colour specialists in the heart of town (your salon name if empty)" />
                )}
                {on && s.type !== "hero" && s.type !== "highlights" && (
                  <Input value={s.heading ?? ""} onChange={(e) => update(i, { heading: e.target.value })} maxLength={80} aria-label={`${name} heading`}
                    placeholder={s.type === "text" ? "Heading, e.g. FAQ, Parking, Offers" : `Heading (optional): ${SECTIONS[s.type]}`} />
                )}
                {on && s.type === "text" && (
                  <Textarea value={s.body ?? ""} onChange={(e) => update(i, { body: e.target.value })} rows={4} maxLength={2000} aria-label={`${name} text`} />
                )}
                {on && (s.type === "services" || s.type === "packages") && (
                  <div role="radiogroup" aria-label={`${name} layout`} className="flex w-fit flex-wrap rounded-lg bg-background p-0.5 text-sm">
                    {(s.type === "services" ? LAYOUTS : LAYOUTS.slice(0, 2)).map(([value, label]) => (
                      <button key={value} type="button" role="radio" aria-checked={(s.layout ?? "list") === value} onClick={() => update(i, { layout: value })}
                        className={cn("rounded-md px-3 py-1 text-muted-foreground hover:text-foreground", (s.layout ?? "list") === value && "bg-card font-medium text-foreground shadow-panel")}>
                        {label}
                      </button>
                    ))}
                  </div>
                )}
                {on && s.type === "highlights" && (
                  <div className="grid gap-2">
                    {(s.items ?? []).map((it, k) => {
                      const items = s.items ?? [];
                      const set = (patch: Partial<typeof it>) => update(i, { items: items.map((x, j) => (j === k ? { ...x, ...patch } : x)) });
                      return (
                        <div key={k} className="grid grid-cols-[minmax(0,1fr)_auto] gap-1.5 rounded-lg bg-background p-2">
                          <Input value={it.title} onChange={(e) => set({ title: e.target.value })} maxLength={40} aria-label={`Highlight ${k + 1} title`}
                            placeholder={["Free consultation", "Organic colour", "Open late"][k % 3]} />
                          <Button type="button" variant="ghost" size="icon-sm" className="self-center" aria-label={`Remove highlight ${k + 1}`}
                            onClick={() => update(i, { items: items.filter((_, j) => j !== k) })}><Trash2 /></Button>
                          <Input value={it.body} onChange={(e) => set({ body: e.target.value })} maxLength={160} aria-label={`Highlight ${k + 1} text`}
                            placeholder="One line about it (optional)" className="col-span-2" />
                        </div>
                      );
                    })}
                    <Button type="button" variant="outline" size="sm" className="w-fit" disabled={(s.items?.length ?? 0) >= MAX_HIGHLIGHTS}
                      onClick={() => update(i, { items: [...(s.items ?? []), { title: "", body: "" }] })}>Add highlight</Button>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
        <Button type="button" variant="outline" className="w-fit" disabled={texts >= MAX_TEXT_SECTIONS}
          onClick={() => setSections((ss) => [...ss, { type: "text", visible: true, heading: "", body: "" }])}>
          Add text section
        </Button>
      </fieldset>
    </ActionForm>
    </div>

    <div className="grid content-start gap-2 lg:h-full lg:grid-rows-[auto_minmax(0,1fr)] lg:overflow-hidden">
      <div className="flex flex-wrap items-center gap-2">
        <p className="mr-auto text-sm text-muted-foreground">
          Preview of your changes. Save page to publish them.
        </p>
        <div role="group" aria-label="Preview size" className="flex rounded-lg bg-muted p-0.5 text-sm">
          {[["Phone", false], ["Wide", true]].map(([label, w]) => (
            <button key={String(label)} type="button" aria-pressed={wide === w} onClick={() => setWide(w as boolean)}
              className={cn("rounded-md px-3 py-1 text-muted-foreground hover:text-foreground", wide === w && "bg-card font-medium text-foreground shadow-panel")}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <iframe ref={frame} src={`/${slug}/preview`} title="Preview of your booking page"
        className={cn("h-[80vh] rounded-xl bg-background shadow-panel ring-1 ring-foreground/[0.07] lg:h-full", wide ? "w-full" : "mx-auto w-[390px] max-w-full")} />
    </div>
    </div>
  );
}
