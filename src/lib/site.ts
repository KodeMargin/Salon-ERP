// The salon's own booking page (tenants.site): theme, tagline, photos, and which sections show in what order.
// No Next or server imports: the editor (client) and tests load this file too.
import { z } from "zod";

/** A cover or gallery photo's object key: site/<tenant id>/<random>.<ext>. Served by /api/logo like logos. */
export const SITE_KEY = /^site\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(png|jpg|webp)$/;
export const imageUrl = (key: string) => `/api/logo?key=${encodeURIComponent(key)}`;
export const MAX_GALLERY = 12;
export const MAX_TEXT_SECTIONS = 5;
export const MAX_HIGHLIGHTS = 4;

/**
 * Templates: a palette (CSS variable overrides on top of Oxblood, globals.css), fonts, and how the page is laid out.
 * font: text; display: the name and headings; script: names on photos and cards (Blush's italic serif), else display.
 * hero: "editorial" name low on the photo, "left" a big slogan on the left, "center" a big slogan centred.
 * nav: "bar" a full-width header, "float" a pill floating over the cover. caps: uppercase headlines.
 * panels: sections as rounded panels instead of full-width bands. color and menu: what picking the template in the
 * editor sets the brand colour and the services layout to (the owner can change both). Font variables come from
 * src/app/[slug]/fonts.ts. The brand colour sets --primary on every template.
 */
export const THEMES = {
  classic: {
    label: "Editorial", hint: "Warm serif, quiet and classic", dark: false, color: "#6b1f2e", menu: "list",
    hero: "editorial", nav: "bar", caps: false, panels: false,
    font: "var(--font-literata), Georgia, serif", display: "var(--font-literata), Georgia, serif", vars: {},
  },
  luxe: {
    label: "Lounge", hint: "Espresso and gold, a slogan over your photo", dark: true, color: "#c49a52", menu: "list",
    hero: "left", nav: "bar", caps: false, panels: false,
    font: "var(--font-jost), system-ui, sans-serif", display: "var(--font-bodoni), Didot, Georgia, serif",
    vars: {
      "--radius": "0.125rem", "--background": "#16100d", "--foreground": "#f2e9df", "--card": "#1f1713", "--card-foreground": "#f2e9df",
      "--popover": "#1f1713", "--popover-foreground": "#f2e9df", "--muted": "#2a201b", "--muted-foreground": "#bfae9f",
      "--secondary": "#2a201b", "--secondary-foreground": "#f2e9df", "--accent": "#2a201b", "--accent-foreground": "#f2e9df",
      "--border": "#33281f", "--input": "#3d3027",
      "--elev-1": "inset 0 1px 0 rgb(255 255 255 / 0.04), 0 0 0 1px rgb(255 255 255 / 0.05), 0 12px 32px -16px rgb(0 0 0 / 0.6)",
    },
  },
  artisan: {
    label: "Artisan", hint: "Floating menu, centred capitals, photo cards", dark: false, color: "#3b2a20", menu: "photos",
    hero: "center", nav: "float", caps: true, panels: false,
    font: "var(--font-jost), system-ui, sans-serif", display: "var(--font-playfair), Georgia, serif",
    vars: {
      "--radius": "0.9rem", "--background": "#ebe6e0", "--foreground": "#231c17", "--card": "#f8f6f3", "--card-foreground": "#231c17",
      "--muted": "#e2dcd4", "--muted-foreground": "#6b5f55", "--secondary": "#e2dcd4", "--accent": "#e2dcd4", "--border": "#d9d1c7", "--input": "#cfc6bb",
    },
  },
  modern: {
    label: "Studio", hint: "Charcoal and bone, bold condensed type", dark: true, color: "#e8e4dc", menu: "list",
    hero: "left", nav: "bar", caps: true, panels: false,
    font: "var(--font-bricolage), system-ui, sans-serif", display: "var(--font-bricolage), system-ui, sans-serif",
    vars: {
      "--display-axes": '"wdth" 75', "--radius": "0.25rem", "--background": "#1a1a1a", "--foreground": "#f2f2f0", "--card": "#232323", "--card-foreground": "#f2f2f0",
      "--popover": "#232323", "--popover-foreground": "#f2f2f0", "--muted": "#2c2c2c", "--muted-foreground": "#a6a6a1",
      "--secondary": "#2c2c2c", "--secondary-foreground": "#f2f2f0", "--accent": "#2c2c2c", "--accent-foreground": "#f2f2f0",
      "--border": "#363636", "--input": "#404040",
      "--elev-1": "inset 0 1px 0 rgb(255 255 255 / 0.04), 0 0 0 1px rgb(255 255 255 / 0.06), 0 12px 32px -16px rgb(0 0 0 / 0.6)",
    },
  },
  blush: {
    label: "Blush", hint: "White and rose, capitals with italic serif", dark: false, color: "#7d1a2c", menu: "photos",
    hero: "editorial", nav: "bar", caps: true, panels: false,
    font: "var(--font-jost), system-ui, sans-serif", display: "var(--font-jost), system-ui, sans-serif",
    script: "var(--font-fraunces), Georgia, serif",
    vars: {
      "--radius": "0.125rem", "--background": "#ffffff", "--foreground": "#231a1b", "--card": "#faf3f2", "--card-foreground": "#231a1b",
      "--muted": "#f4e8e7", "--muted-foreground": "#75605f", "--secondary": "#f4e8e7", "--accent": "#f4e8e7", "--border": "#efdfdd", "--input": "#e6d3d1",
    },
  },
  soft: {
    label: "Soft", hint: "Rounded panels, light and airy", dark: false, color: "#5b7562", menu: "grid",
    hero: "editorial", nav: "bar", caps: false, panels: true,
    font: "var(--font-nunito), system-ui, sans-serif", display: "var(--font-fraunces), Georgia, serif",
    vars: {
      "--display-axes": '"SOFT" 100', "--radius": "1.1rem", "--background": "#f1f0ec", "--foreground": "#22261f", "--card": "#ffffff", "--card-foreground": "#22261f",
      "--muted": "#e9e8e2", "--muted-foreground": "#5f655b", "--secondary": "#e9e8e2", "--accent": "#e9e8e2", "--border": "#e2e1da", "--input": "#d8d7cf",
    },
  },
} satisfies Record<string, Theme>;
type Theme = {
  label: string; hint: string; dark: boolean; color: string; menu: "list" | "grid" | "photos";
  hero: "editorial" | "left" | "center"; nav: "bar" | "float"; caps: boolean; panels: boolean;
  font: string; display: string; script?: string; vars: Record<string, string>;
};
export type ThemeName = keyof typeof THEMES;

/** Section types, in the default order. `text` is the owner's own heading + text and may repeat. */
export const SECTIONS = {
  hero: "Cover", highlights: "Why choose us", about: "About", services: "Services", packages: "Packages", team: "Meet the team", gallery: "Gallery",
  hours: "Opening hours", location: "Find us", contact: "Contact", policy: "Booking policy", text: "Text",
} as const;
export type SectionType = keyof typeof SECTIONS;
const TYPES = Object.keys(SECTIONS) as [SectionType, ...SectionType[]];

const sectionSchema = z.object({
  type: z.enum(TYPES),
  visible: z.boolean(),
  heading: z.string().trim().max(80).optional(), // overrides the default heading; a text section's own heading
  body: z.string().trim().max(2000).optional(), // text sections only
  layout: z.enum(["list", "grid", "photos"]).optional(), // services and packages (photos: services only)
  items: z.array(z.object({ title: z.string().trim().max(40), body: z.string().trim().max(160) })).max(MAX_HIGHLIGHTS).optional(), // highlights
});
export type Section = z.infer<typeof sectionSchema>;

export const siteSchema = z.object({
  theme: z.enum(Object.keys(THEMES) as [ThemeName, ...ThemeName[]]),
  tagline: z.string().trim().max(120),
  cover: z.string().regex(SITE_KEY).nullable(),
  gallery: z.array(z.string().regex(SITE_KEY)).max(MAX_GALLERY),
  photos: z.record(z.uuid(), z.string().regex(SITE_KEY)), // a photo per service category id, for the "photos" menu
  sections: z.array(sectionSchema).max(TYPES.length - 1 + MAX_TEXT_SECTIONS).refine(
    (ss) => TYPES.every((t) => t === "text" || ss.filter((s) => s.type === t).length <= 1),
    "Each section can appear once.",
  ).refine((ss) => ss.filter((s) => s.type === "text").length <= MAX_TEXT_SECTIONS, `Add at most ${MAX_TEXT_SECTIONS} text sections.`),
});
export type Site = z.infer<typeof siteSchema>;

/** The page before the owner changes anything: about and contact on top, then services and packages (as before). */
export const DEFAULT_SITE: Site = {
  theme: "classic", tagline: "", cover: null, gallery: [], photos: {},
  sections: [
    ...(["about", "contact", "services", "packages"] as const).map((type) => ({ type, visible: true })),
    ...(["hero", "highlights", "team", "gallery", "hours", "location", "policy"] as const).map((type) => ({ type, visible: false })),
  ],
};

/** tenants.site as stored ('{}' for salons that never edited it) to a whole Site. Bad data falls back to the default. */
export function readSite(raw: unknown): Site {
  const parsed = siteSchema.safeParse({ ...DEFAULT_SITE, ...(raw && typeof raw === "object" ? raw : {}) });
  const site = parsed.success ? parsed.data : structuredClone(DEFAULT_SITE);
  // Section types added after the salon last saved show up at the end, hidden, so the editor lists them.
  for (const type of TYPES) if (type !== "text" && !site.sections.some((s) => s.type === type)) site.sections.push({ type, visible: false });
  return site;
}

/** The page's CSS variables: the theme's, then the brand colour as --primary with readable text on top. */
export function pageStyle(site: Site, brandColor: string | null) {
  // Unset (or the old #111827 form default) means Oxblood.
  const c = /^#[0-9a-f]{6}$/i.test(brandColor ?? "") && brandColor!.toLowerCase() !== "#111827" ? brandColor! : "#6b1f2e";
  const n = parseInt(c.slice(1), 16);
  const light = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255 > 0.6;
  const theme = THEMES[site.theme];
  const family = `"Twemoji Country Flags", ${theme.font}`; // flags first, as in globals.css
  const style: Record<string, string> = {
    ...theme.vars,
    // :root resolves these to Literata before they inherit, so all three are set here (.font-heading reads one of
    // them, depending on the build). The font-sans utility has Literata inlined, so the wrapper sets the family itself.
    "--font-sans": family, "--font-serif": family, "--font-heading": family, fontFamily: family,
    "--display": theme.display, // view.tsx's names and headings
    "--script": "script" in theme ? theme.script : theme.display, // names on photos and cards
    "--primary": c, "--ring": c, "--primary-foreground": light ? "#111827" : "#ffffff",
    colorScheme: theme.dark ? "dark" : "light",
  };
  return style as React.CSSProperties;
}
