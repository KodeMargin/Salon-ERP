import { test } from "node:test";
import assert from "node:assert/strict";
import { imageType, LOGO_KEY } from "./storage.ts";

const bytes = (...xs) => new Uint8Array([...xs, ...new Array(12).fill(0)]);
const ascii = (s) => [...s].map((c) => c.charCodeAt(0));

test("imageType reads the magic bytes, not the name", () => {
  assert.equal(imageType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a)), "png");
  assert.equal(imageType(bytes(0xff, 0xd8, 0xff, 0xe0)), "jpg");
  assert.equal(imageType(new Uint8Array([...ascii("RIFF"), 1, 2, 3, 4, ...ascii("WEBP")])), "webp");
  assert.equal(imageType(new Uint8Array(ascii("<svg onload=alert(1)>"))), null);
  assert.equal(imageType(new Uint8Array(ascii("<html><script>"))), null);
  assert.equal(imageType(new Uint8Array([])), null);
});

test("LOGO_KEY only matches logo keys", () => {
  const id = "0b6d3c1e-5a2f-4c1d-9e3b-7f8a9b0c1d2e";
  assert.ok(LOGO_KEY.test(`logos/${id}/${id}.png`));
  assert.ok(!LOGO_KEY.test(`users/${id}/${id}.png`));
  assert.ok(!LOGO_KEY.test(`logos/${id}/../x.png`));
  assert.ok(!LOGO_KEY.test(`logos/${id}/${id}.svg`));
});
