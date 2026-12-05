import assert from "node:assert/strict";
import { test } from "node:test";
import { cancelled, confirmation, fill } from "./email.ts";

const b = {
  id: "b1", start_at: new Date("2026-12-08T10:00:00Z"), end_at: new Date("2026-12-08T11:00:00Z"), status: "booked", price: "45",
  customer_note: null, service_name: "Cut", price_from: false, staff_name: "Sam", customer_name: "<b>Al</b>", customer_email: "a@x.test",
  customer_phone: null, tenant: { id: "t", slug: "glam", name: "Glam & Co", email: null, phone: null, address: null, timezone: "UTC", currency: "USD" },
};

test("fill: known placeholders only", () => {
  assert.equal(fill("Hi {name}, {nope} at {salon}", { name: "Al", salon: "Glam" }), "Hi Al, {nope} at Glam");
});

test("template: heading, paragraphs, escaped values and salon text", () => {
  const m = confirmation(b, "tok", { subject: "Booked {service}\nat {salon}", body: "Hi {name}\n\nSee you <soon>\nbye" });
  assert.equal(m.subject, "Booked Cut at Glam & Co");
  assert.match(m.html, /<h1[^>]*>Hi &lt;b&gt;Al&lt;\/b&gt;<\/h1>/);
  assert.match(m.html, /<p>See you &lt;soon&gt;<br>bye<\/p>/);
  assert.doesNotMatch(m.html, /<b>Al/);
  assert.match(m.html, /booking\/b1\?t=tok/);
});

test("defaults: no template = the built-in wording; cancelled links to the booking page", () => {
  const m = cancelled(b);
  assert.equal(m.subject, "Booking cancelled: Cut at Glam & Co");
  assert.match(m.html, /\/glam"/);
});
