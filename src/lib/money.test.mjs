import { test } from "node:test";
import assert from "node:assert/strict";
import { overLimit, parseDiscount, priceSale, settle, spread, tenderOptions } from "./money.ts";

const line = (unit, taxRate = 0, extra = {}) => ({ unit, quantity: 1, taxRate, ...extra });

test("parseDiscount: percent, amount, blank, invalid", () => {
  assert.deepEqual(parseDiscount("10%"), { kind: "pct", value: 10 });
  assert.deepEqual(parseDiscount(" 12.5 % "), { kind: "pct", value: 12.5 });
  assert.deepEqual(parseDiscount("5.50"), { kind: "fixed", value: 550 });
  assert.equal(parseDiscount(""), null);
  assert.equal(parseDiscount("120%"), undefined);
  assert.equal(parseDiscount("-5"), undefined);
  assert.equal(parseDiscount("abc"), undefined);
});

test("spread adds up exactly and never exceeds a weight", () => {
  assert.deepEqual(spread(100, [1, 1, 1]), [34, 33, 33]);
  assert.deepEqual(spread(0, [5, 5]), [0, 0]);
  assert.deepEqual(spread(7, [0, 10]), [0, 7]);
  assert.deepEqual(spread(5, [0, 0]), [0, 0]);
  const s = spread(999, [333, 1, 2000]);
  assert.equal(s.reduce((a, b) => a + b), 999);
});

test("inclusive tax is worked out of the price, per line", () => {
  // 118.00 at 18% inclusive: 18.00 tax, total stays 118.00
  const p = priceSale([line(11800, 18), line(1000, 0)], null, true);
  assert.deepEqual(p.lines[0], { gross: 11800, discount: 0, tax: 1800, total: 11800 });
  assert.equal(p.tax, 1800);
  assert.equal(p.total, 12800);
});

test("exclusive tax is added on top, rounded per line", () => {
  // 3 lines of 0.33 at 7.5%: 2.475 cents each → 2 per line (not 7 on the sum of 99 → 7.425)
  const p = priceSale([line(33, 7.5), line(33, 7.5), line(33, 7.5)], null, false);
  assert.deepEqual(p.lines.map((l) => l.tax), [2, 2, 2]);
  assert.equal(p.total, 99 + 6);
});

test("several rates on one bill", () => {
  const p = priceSale([line(10000, 18), line(5000, 8), line(2000, 0)], null, false);
  assert.deepEqual(p.lines.map((l) => l.tax), [1800, 400, 0]);
  assert.equal(p.total, 17000 + 2200);
});

test("line discount then bill discount, shared in proportion; tax on what's left", () => {
  const p = priceSale(
    [line(10000, 10, { discount: { kind: "pct", value: 10 } }), line(5000, 10)],
    { kind: "fixed", value: 1400 },
    false,
  );
  // line 1: 100 - 10% = 90; bill 14 shared 90:50 → 9 and 5
  assert.deepEqual(p.lines.map((l) => l.discount), [1000 + 900, 500]);
  assert.deepEqual(p.lines.map((l) => l.tax), [810, 450]);
  assert.equal(p.discount, 2400);
  assert.equal(p.total, 8100 + 810 + 4500 + 450);
});

test("a discount never goes below zero and never touches gift cards", () => {
  const p = priceSale([line(1000, 0, { discount: { kind: "fixed", value: 5000 } }), line(5000, 0, { noDiscount: true })], { kind: "pct", value: 50 }, true);
  assert.deepEqual(p.lines.map((l) => l.total), [0, 5000]);
  assert.equal(p.discountable, 1000);
});

test("quantity multiplies the unit price", () => {
  assert.equal(priceSale([{ unit: 250, quantity: 3, taxRate: 0 }], null, true).total, 750);
});

test("settle: exact, part, cash change, refused overpayment", () => {
  assert.deepEqual(settle([{ method: "card", amount: 500 }], 500), { pays: [{ method: "card", amount: 500 }], change: 0 });
  assert.deepEqual(settle([{ method: "card", amount: 200 }], 500), { pays: [{ method: "card", amount: 200 }], change: 0 });
  assert.deepEqual(settle([{ method: "cash", amount: 1000 }, { method: "card", amount: 300 }], 1000), {
    pays: [{ method: "cash", amount: 700, tendered: 1000 }, { method: "card", amount: 300 }], change: 300 });
  // Two 5000 notes for a 7000 bill: 7000 kept, 10000 received, 3000 change.
  assert.deepEqual(settle([{ method: "cash", amount: 1000000 }], 700000), { pays: [{ method: "cash", amount: 700000, tendered: 1000000 }], change: 300000 });
  assert.deepEqual(settle([{ method: "cash", amount: 100 }, { method: "card", amount: 300 }], 300),
    { pays: [{ method: "card", amount: 300 }], change: 100 });
  assert.equal(typeof settle([{ method: "card", amount: 600 }], 500), "string");
  assert.equal(typeof settle([{ method: "cash", amount: 0 }], 500), "string");
});

test("overLimit compares the discount with the salon's limit", () => {
  assert.equal(overLimit({ discount: 2000, discountable: 10000 }, 20), false);
  assert.equal(overLimit({ discount: 2001, discountable: 10000 }, 20), true);
  assert.equal(overLimit({ discount: 9999, discountable: 10000 }, null), false);
});

test("tenderOptions: the next round amounts up, at most three", () => {
  assert.deepEqual(tenderOptions(700000), [1000000]);
  assert.deepEqual(tenderOptions(735000), [750000, 800000, 1000000]);
  assert.deepEqual(tenderOptions(6500), [7000, 8000, 10000]);
  assert.deepEqual(tenderOptions(1230), [1300, 1500, 2000]);
  assert.deepEqual(tenderOptions(0), []);
});
