import { test } from "node:test";
import assert from "node:assert/strict";
import { parseHours } from "./create-tenant.ts";

test("parseHours: ranges, lists, wrap-around and split shifts", () => {
  assert.deepEqual(parseHours({ "tue-thu": "09:00-18:00" }).map((h) => h.weekday), [2, 3, 4]);
  assert.deepEqual(parseHours({ "fri-mon": "10:00-14:00" }).map((h) => h.weekday), [5, 6, 0, 1]);
  assert.deepEqual(parseHours({ "mon,wed": "09:00-17:00" }).map((h) => h.weekday), [1, 3]);
  assert.deepEqual(parseHours({ sat: "09:00-13:00,14:00-18:00" }), [
    { weekday: 6, start: "09:00", end: "13:00" },
    { weekday: 6, start: "14:00", end: "18:00" },
  ]);
  assert.throws(() => parseHours({ funday: "09:00-18:00" }));
  assert.throws(() => parseHours({ mon: "18:00-09:00" }));
});
