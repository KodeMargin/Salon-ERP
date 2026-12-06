import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_SITE, pageStyle, readSite, SECTIONS, siteSchema, THEMES } from "./site.ts";

const id = "0b6d3c1e-5a2f-4c1d-9e3b-7f8a9b0c1d2e";
const visible = (s) => s.sections.filter((x) => x.visible).map((x) => x.type);

test("a salon that never edited its page gets today's layout", () => {
  const s = readSite({});
  assert.deepEqual(visible(s), ["about", "contact", "services", "packages"]);
  assert.equal(s.theme, "classic");
  // Every type but text is listed once, so the editor can show and reorder all of them.
  assert.deepEqual(s.sections.map((x) => x.type).sort(), Object.keys(SECTIONS).filter((t) => t !== "text").sort());
  assert.ok(siteSchema.safeParse(DEFAULT_SITE).success);
});

test("bad stored data falls back to the default instead of breaking the page", () => {
  for (const raw of [null, "x", { theme: "neon" }, { sections: [{ type: "script", visible: true }] }, { cover: "logos/../../x" }]) {
    assert.deepEqual(visible(readSite(raw)), visible(DEFAULT_SITE), JSON.stringify(raw));
  }
});

test("saved order is kept, and section types added later are appended hidden", () => {
  const s = readSite({ theme: "luxe", sections: [{ type: "services", visible: true }, { type: "hero", visible: true }] });
  assert.deepEqual(visible(s), ["services", "hero"]);
  assert.equal(s.theme, "luxe");
  assert.ok(s.sections.find((x) => x.type === "gallery" && !x.visible));
});

test("schema: one of each section, a few text sections, only site/ keys for photos", () => {
  const base = { ...DEFAULT_SITE };
  assert.ok(!siteSchema.safeParse({ ...base, sections: [...base.sections, { type: "services", visible: true }] }).success);
  const text = (n) => Array.from({ length: n }, () => ({ type: "text", visible: true, heading: "FAQ", body: "Parking behind." }));
  assert.ok(siteSchema.safeParse({ ...base, sections: [...base.sections, ...text(5)] }).success);
  assert.ok(!siteSchema.safeParse({ ...base, sections: [...base.sections, ...text(6)] }).success);
  assert.ok(siteSchema.safeParse({ ...base, cover: `site/${id}/${id}.webp` }).success);
  assert.ok(!siteSchema.safeParse({ ...base, cover: `logos/${id}/${id}.webp` }).success);
});

test("pageStyle: brand colour with readable text, theme vars, Oxblood when unset", () => {
  assert.equal(pageStyle(DEFAULT_SITE, "#ffeb3b")["--primary-foreground"], "#111827");
  assert.equal(pageStyle(DEFAULT_SITE, "#1a237e")["--primary-foreground"], "#ffffff");
  assert.equal(pageStyle(DEFAULT_SITE, null)["--primary"], "#6b1f2e");
  assert.equal(pageStyle(DEFAULT_SITE, "#111827")["--primary"], "#6b1f2e");
  const luxe = pageStyle({ ...DEFAULT_SITE, theme: "luxe" }, null);
  assert.equal(luxe.colorScheme, "dark");
  assert.match(luxe["--font-sans"], /--font-jost/);
  assert.match(luxe["--display"], /--font-bodoni/);
});

test("templates: highlights capped, photos keyed by category id, every template complete", () => {
  const base = { ...DEFAULT_SITE };
  const hl = (n) => ({ type: "highlights", visible: true, items: Array.from({ length: n }, () => ({ title: "Open late", body: "" })) });
  const others = base.sections.filter((s) => s.type !== "highlights");
  assert.ok(siteSchema.safeParse({ ...base, sections: [...others, hl(4)] }).success);
  assert.ok(!siteSchema.safeParse({ ...base, sections: [...others, hl(5)] }).success);
  assert.ok(siteSchema.safeParse({ ...base, photos: { [id]: `site/${id}/${id}.jpg` } }).success);
  assert.ok(!siteSchema.safeParse({ ...base, photos: { "not-a-uuid": `site/${id}/${id}.jpg` } }).success);
  assert.ok(!siteSchema.safeParse({ ...base, photos: { [id]: `logos/${id}/${id}.jpg` } }).success);
  assert.deepEqual(readSite({ theme: "artisan" }).photos, {});
  for (const theme of Object.keys(THEMES)) {
    const st = pageStyle({ ...DEFAULT_SITE, theme }, THEMES[theme].color);
    assert.ok(st["--display"] && st["--script"], theme);
    assert.equal(st["--primary"], THEMES[theme].color === "#111827" ? "#6b1f2e" : THEMES[theme].color);
  }
  assert.match(pageStyle({ ...DEFAULT_SITE, theme: "blush" }, null)["--script"], /--font-fraunces/);
});
