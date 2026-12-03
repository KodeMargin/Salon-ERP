import assert from "node:assert/strict";
import { test } from "node:test";
import { addMonths, billingState, extendPaidUntil } from "./billing.ts";

test("addMonths clamps to the month end", () => {
  assert.equal(addMonths("2026-01-31", 1), "2026-02-28");
  assert.equal(addMonths("2028-01-31", 1), "2028-02-29");
  assert.equal(addMonths("2026-11-15", 3), "2027-02-15");
});

test("a payment extends a running period, or starts from the payment day", () => {
  assert.equal(extendPaidUntil("2026-12-20", "2026-12-04", 1), "2027-01-20"); // paid early: no days lost
  assert.equal(extendPaidUntil("2026-11-01", "2026-12-04", 1), "2027-01-04"); // lapsed: starts again today
  assert.equal(extendPaidUntil(null, "2026-12-04", 12), "2027-12-04");
});

test("billing state", () => {
  const t = (o) => billingState({ status: "active", paidUntil: null, trialEndsOn: null, monthlyFee: 50, ...o }, "2026-12-04");
  assert.equal(t({}), "overdue");
  assert.equal(t({ paidUntil: "2026-12-03" }), "overdue");
  assert.equal(t({ paidUntil: "2026-12-11" }), "due_soon");
  assert.equal(t({ paidUntil: "2026-12-12" }), "paid");
  assert.equal(t({ monthlyFee: 0 }), "no_fee");
  assert.equal(t({ status: "trial", trialEndsOn: "2026-12-04" }), "trial");
  assert.equal(t({ status: "trial", trialEndsOn: "2026-12-03" }), "trial_ended");
  assert.equal(t({ status: "paused", paidUntil: "2027-01-01" }), "paused");
});
