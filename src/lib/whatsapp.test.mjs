import assert from "node:assert/strict";
import { test } from "node:test";
import { bookingWhatsAppMessage, bookingWhatsAppUrl, whatsAppPhone, whatsAppUrl } from "./whatsapp.ts";

const sample = {
  customerName: "Nethmi Perera",
  salonName: "Aura Salon",
  salonAddress: "42 Galle Rd, Colombo 03",
  serviceName: "Haircut & Blow-dry",
  staffName: "Dilani",
  when: "Sat, 12 Dec · 2:30 PM",
  duration: "45 min",
  price: "LKR 3,500",
};

test("whatsAppPhone: strips formatting and rejects invalid/short numbers", () => {
  assert.equal(whatsAppPhone("+94 77 123 4567"), "94771234567");
  assert.equal(whatsAppPhone("+94771234567"), "94771234567");
  assert.equal(whatsAppPhone("123"), null);
  assert.equal(whatsAppPhone(null), null);
  assert.equal(whatsAppPhone(""), null);
});

test("whatsAppUrl: builds encoded wa.me URL", () => {
  const url = whatsAppUrl("+94771234567", "Hi there & welcome!");
  assert.equal(url, "https://wa.me/94771234567?text=Hi%20there%20%26%20welcome!");
  assert.equal(whatsAppUrl(null, "Hi"), null);
});

test("bookingWhatsAppMessage: formats confirmation, reminder and cancelled messages", () => {
  const confirm = bookingWhatsAppMessage("confirmation", sample);
  assert.match(confirm, /^Hi Nethmi, your appointment at \*Aura Salon\* is booked!/);
  assert.match(confirm, /\*When:\* Sat, 12 Dec · 2:30 PM \(45 min\)/);
  assert.match(confirm, /\*Service:\* Haircut & Blow-dry with Dilani/);
  assert.match(confirm, /\*Price:\* LKR 3,500/);
  assert.match(confirm, /\*Where:\* 42 Galle Rd, Colombo 03/);

  const reminder = bookingWhatsAppMessage("reminder", { ...sample, salonAddress: null });
  assert.match(reminder, /^Hi Nethmi, friendly reminder/);
  assert.match(reminder, /reply \*YES\* to confirm/);
  assert.doesNotMatch(reminder, /\*Price:\*/);
  assert.doesNotMatch(reminder, /\*Where:\*/);

  const cancelled = bookingWhatsAppMessage("cancelled", sample);
  assert.match(cancelled, /has been cancelled/);
  assert.match(cancelled, /Haircut & Blow-dry/);
});

test("bookingWhatsAppUrl: returns ready-to-open wa.me link", () => {
  const url = bookingWhatsAppUrl("+94771234567", "reminder", sample);
  assert.ok(url && url.startsWith("https://wa.me/94771234567?text="));
  assert.match(decodeURIComponent(url), /friendly reminder/);
});
