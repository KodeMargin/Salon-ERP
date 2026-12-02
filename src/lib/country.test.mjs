import { test } from "node:test";
import assert from "node:assert/strict";
import { countries, flag, formatPhone, toE164 } from "./country.ts";

test("toE164 normalises to international format", () => {
  assert.equal(toE164("+94 77 123 4567"), "+94771234567");
  assert.equal(toE164("0771234567", "LK"), "+94771234567");
  assert.equal(toE164("(415) 555-2671", "US"), "+14155552671");
  assert.equal(toE164("+44 20 7946 0958"), "+442079460958");
});

test("toE164 rejects numbers without a country, and invalid ones", () => {
  assert.equal(toE164("0771234567"), null); // no "+" and no country: ambiguous worldwide
  assert.equal(toE164("12345", "LK"), null);
  assert.equal(toE164("not a phone"), null);
});

test("formatPhone", () => {
  assert.equal(formatPhone("+94771234567"), "+94 77 123 4567");
});

test("countries carry name, calling code, flag and currency", () => {
  assert.deepEqual(
    countries.find((c) => c.code === "LK"),
    { code: "LK", name: "Sri Lanka", callingCode: "+94", flag: "🇱🇰", currency: "LKR" },
  );
  assert.equal(flag("us"), "🇺🇸");
  assert.ok(countries.length > 200);
});
