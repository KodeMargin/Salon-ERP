import { test } from "node:test";
import assert from "node:assert/strict";
import { socialHandle, websiteUrl } from "./validation.ts";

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
