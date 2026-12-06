import { test } from "node:test";
import assert from "node:assert/strict";
import { formatExperience } from "./format.ts";
import { experienceYears, socialHandle, websiteUrl } from "./validation.ts";

test("socialHandle keeps the bare handle from @name, name or a pasted link", () => {
  const tiktok = socialHandle("tiktok.com", /^[A-Za-z0-9._]{2,24}$/, "bad");
  for (const s of ["@glam.studio", "glam.studio", "https://www.tiktok.com/@glam.studio", "tiktok.com/@glam.studio/"])
    assert.equal(tiktok.parse(s), "glam.studio");
  assert.equal(tiktok.parse(""), null);
  assert.ok(!tiktok.safeParse("https://evil.com/x").success);
  const fb = socialHandle("facebook.com", /^([A-Za-z0-9.-]{1,100}|profile\.php\?id=\d{1,20})$/, "bad");
  assert.equal(fb.parse("https://m.facebook.com/profile.php?id=123"), "profile.php?id=123");
});

test("websiteUrl adds https:// and refuses non-web URLs", () => {
  assert.equal(websiteUrl.parse("glamstudio.com"), "https://glamstudio.com");
  assert.equal(websiteUrl.parse("http://glamstudio.com/book"), "http://glamstudio.com/book");
  assert.equal(websiteUrl.parse(""), null);
  for (const s of ["javascript:alert(1)", "localhost", "https://", "ftp://x.com"]) assert.ok(!websiteUrl.safeParse(s).success, s);
});

test("years of experience: blank is none, whole years 0-70, and how they read", () => {
  assert.equal(experienceYears.parse(""), null);
  assert.equal(experienceYears.parse(undefined), null);
  assert.equal(experienceYears.parse("8"), 8);
  for (const bad of ["-1", "71", "2.5", "abc"]) assert.equal(experienceYears.safeParse(bad).success, false, bad);
  assert.equal(formatExperience(null), null);
  assert.equal(formatExperience(0), "New to the team");
  assert.equal(formatExperience(1), "1 year's experience");
  assert.equal(formatExperience(8), "8 years' experience");
});
