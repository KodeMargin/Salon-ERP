import { test } from "node:test";
import assert from "node:assert/strict";
import { DETAILS_TOKEN, detailsMessage, linkExpired, smsUrl, SOURCE_LABEL, SOURCES, whatsappUrl } from "./customer-details.ts";

test("details links expire 30 days after they're made", () => {
  const now = Date.parse("2026-12-31T12:00:00Z");
  assert.equal(linkExpired(null, now), true);
  assert.equal(linkExpired("2026-12-02T12:00:00Z", now), false); // 29 days
  assert.equal(linkExpired(new Date("2026-11-30T12:00:00Z"), now), true); // 31 days
});

test("the token pattern matches newManageToken's 32 base64url bytes and nothing else", () => {
  assert.ok(DETAILS_TOKEN.test("a".repeat(43)));
  assert.ok(DETAILS_TOKEN.test("AZaz09-_".repeat(5) + "abc"));
  assert.ok(!DETAILS_TOKEN.test("a".repeat(42)));
  assert.ok(!DETAILS_TOKEN.test("a".repeat(42) + "/"));
});

test("the share message and links carry the link, addressed to the first name", () => {
  const link = "https://example.com/my-salon/details/abc";
  const text = detailsMessage("  Nimali Perera ", "Aura", link);
  assert.match(text, /^Hi Nimali, Aura here\./);
  assert.ok(text.endsWith(link));
  assert.equal(whatsappUrl("+94771234567", "a b&c"), "https://wa.me/94771234567?text=a%20b%26c");
  assert.equal(whatsappUrl(null, "x"), "https://wa.me/?text=x");
  assert.equal(smsUrl("+94771234567", "a b"), "sms:+94771234567?&body=a%20b");
});

test("every source has a customer-facing label", () => {
  for (const s of SOURCES) assert.ok(SOURCE_LABEL[s], s);
});
