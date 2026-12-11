import { test } from "node:test";
import assert from "node:assert/strict";
import { getSlots, isPastBookingDay, isStatusBlockedByExpiry, plansAt, rankStaff, splitPrice } from "./availability.ts";

const all = (start, end) => [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, start, end }));
const at = (iso) => new Date(iso);

/** Chicago salon, 60-min service on a 60-min grid, open 09:00-12:00 every day, one stylist "a". One line unless `lines` is given. */
const input = ({ staffIds = ["a"], durationMin = 60, bufferMin = 0, ...over } = {}) => ({
  timezone: "America/Chicago",
  slotIntervalMin: 60,
  minNoticeMin: 0,
  maxAdvanceDays: 60,
  lines: [{ staffIds, durationMin, bufferMin }],
  businessHours: all("09:00", "12:00"),
  staffHours: all("09:00", "12:00").map((r) => ({ ...r, staffId: "a" })),
  timeOff: [],
  bookings: [],
  closures: [],
  date: "2027-03-10",
  now: at("2027-03-01T00:00Z"),
  ...over,
});
const times = (slots) => slots.map((s) => s.start.toISOString().slice(11, 16));

test("plain day: 09:00, 10:00, 11:00 CST = 15:00Z…", () => {
  assert.deepEqual(times(getSlots(input())), ["15:00", "16:00", "17:00"]);
});

test("DST spring forward: same local times, one hour earlier in UTC", () => {
  assert.deepEqual(times(getSlots(input({ date: "2027-03-13" }))), ["15:00", "16:00", "17:00"]); // CST
  assert.deepEqual(times(getSlots(input({ date: "2027-03-14" }))), ["14:00", "15:00", "16:00"]); // CDT
});

test("DST spring forward: a window across 02:00 is only 4 real hours", () => {
  const hours = all("00:00", "05:00");
  const slots = getSlots(input({ date: "2027-03-14", businessHours: hours, staffHours: hours.map((r) => ({ ...r, staffId: "a" })) }));
  assert.equal(slots.length, 4);
});

test("DST fall back: back to UTC-6", () => {
  assert.deepEqual(times(getSlots(input({ date: "2027-11-07", now: at("2027-11-01T00:00Z") }))), ["15:00", "16:00", "17:00"]);
  assert.deepEqual(times(getSlots(input({ date: "2027-11-06", now: at("2027-11-01T00:00Z") }))), ["14:00", "15:00", "16:00"]);
});

test("split shift, intersected with business hours", () => {
  const staffHours = [
    { weekday: 3, start: "08:00", end: "10:00", staffId: "a" }, // starts before opening
    { weekday: 3, start: "11:00", end: "13:00", staffId: "a" }, // ends after closing
  ];
  assert.deepEqual(times(getSlots(input({ staffHours }))), ["15:00", "17:00"]); // 09:00 and 11:00 local
});

test("booking touching a window edge blocks only its own hour", () => {
  const bookings = [{ staffId: "a", start: at("2027-03-10T15:00Z"), end: at("2027-03-10T16:00Z") }];
  assert.deepEqual(times(getSlots(input({ bookings }))), ["16:00", "17:00"]);
});

test("buffer pads both sides of a booking", () => {
  const bookings = [{ staffId: "a", start: at("2027-03-10T16:00Z"), end: at("2027-03-10T17:00Z") }];
  const slots = getSlots(input({ bookings, bufferMin: 15, slotIntervalMin: 15 }));
  // 09:00 would end at 10:00, inside the 15-min buffer before the 10:00 booking; next free is 11:15 local.
  assert.deepEqual(times(slots), []);
  const short = getSlots(input({ bookings, bufferMin: 15, slotIntervalMin: 15, durationMin: 30 }));
  assert.deepEqual(times(short), ["15:00", "15:15", "17:15", "17:30"]);
});

test("off-grid booking end: next slot snaps up to the grid", () => {
  const bookings = [{ staffId: "a", start: at("2027-03-10T15:00Z"), end: at("2027-03-10T15:50Z") }];
  assert.deepEqual(times(getSlots(input({ bookings, slotIntervalMin: 15 }))), ["16:00", "16:15", "16:30", "16:45", "17:00"]);
});

test("time off overlapping part of the day", () => {
  const timeOff = [{ staffId: "a", start: at("2027-03-10T14:00Z"), end: at("2027-03-10T16:30Z") }];
  assert.deepEqual(times(getSlots(input({ timeOff, slotIntervalMin: 30 }))), ["16:30", "17:00"]);
});

test("min notice cut-off", () => {
  assert.deepEqual(times(getSlots(input({ now: at("2027-03-10T14:30Z"), minNoticeMin: 120 }))), ["17:00"]);
});

test("closure day and past days are empty", () => {
  assert.deepEqual(getSlots(input({ closures: ["2027-03-10"] })), []);
  assert.deepEqual(getSlots(input({ now: at("2027-03-11T12:00Z") })), []);
});

test("max advance edge counts from today in the salon zone", () => {
  // 2027-03-01T03:00Z is still Feb 28 in Chicago, so +10 days = Mar 10 is allowed, Mar 11 is not.
  const now = at("2027-03-01T03:00Z");
  assert.equal(getSlots(input({ now, maxAdvanceDays: 10 })).length, 3);
  assert.deepEqual(getSlots(input({ now, maxAdvanceDays: 10, date: "2027-03-11" })), []);
});

test("any: union of staff, then fewest bookings that day goes first", () => {
  const staffHours = [...all("09:00", "12:00").map((r) => ({ ...r, staffId: "a" })), ...all("09:00", "12:00").map((r) => ({ ...r, staffId: "b" }))];
  const bookings = [{ staffId: "a", start: at("2027-03-10T15:00Z"), end: at("2027-03-10T16:00Z") }];
  const slots = getSlots(input({ staffIds: ["a", "b"], staffHours, bookings }));
  assert.deepEqual(slots.map((s) => s.staffIds), [["b"], ["a", "b"], ["a", "b"]]);
  assert.deepEqual(rankStaff(["a", "b"], bookings, "2027-03-10", "America/Chicago"), ["b", "a"]);
  assert.deepEqual(rankStaff(["a", "b"], [], "2027-03-10", "America/Chicago"), ["a", "b"]); // tie: display order
});

test("NFR-05: 10 staff, busy day, well under 500 ms", () => {
  const staffIds = Array.from({ length: 10 }, (_, i) => `s${i}`);
  const hours = all("08:00", "20:00");
  const staffHours = staffIds.flatMap((staffId) => hours.map((r) => ({ ...r, staffId })));
  const bookings = staffIds.flatMap((staffId) =>
    Array.from({ length: 8 }, (_, h) => ({ staffId, start: at(`2027-03-10T${14 + h}:00Z`), end: at(`2027-03-10T${14 + h}:30Z`) })));
  const t = performance.now();
  getSlots(input({ staffIds, businessHours: hours, staffHours, bookings, slotIntervalMin: 5, durationMin: 30 }));
  const ms = performance.now() - t;
  console.log(`getSlots, 10 staff: ${ms.toFixed(1)} ms`);
  assert.ok(ms < 500);
});

const both = [...all("09:00", "12:00").map((r) => ({ ...r, staffId: "a" })), ...all("09:00", "12:00").map((r) => ({ ...r, staffId: "b" }))];

test("1.14: each booking keeps its own buffer; the larger of the two applies", () => {
  const bookings = [{ staffId: "a", start: at("2027-03-10T16:00Z"), end: at("2027-03-10T17:00Z"), bufferMin: 30 }];
  // 30-min line with no buffer of its own: the booking's 30 min still keep 09:30 and 11:00 local clear.
  assert.deepEqual(times(getSlots(input({ bookings, slotIntervalMin: 30, durationMin: 30 }))), ["15:00", "17:30"]);
  assert.deepEqual(times(getSlots(input({ bookings, slotIntervalMin: 30, durationMin: 30, bufferMin: 0 }))), ["15:00", "17:30"]);
  const noBuf = [{ ...bookings[0], bufferMin: 0 }];
  assert.deepEqual(times(getSlots(input({ bookings: noBuf, slotIntervalMin: 30, durationMin: 30 }))), ["15:00", "15:30", "17:00", "17:30"]);
});

test("1.15: duration per staff member (their level)", () => {
  const lines = [{ staffIds: ["a", "b"], durationMin: 60, durations: { b: 120 }, bufferMin: 0 }];
  const slots = getSlots(input({ lines, staffHours: both }));
  assert.deepEqual(slots.map((s) => [s.start.toISOString().slice(11, 16), s.staffIds]),
    [["15:00", ["a", "b"]], ["16:00", ["a", "b"]], ["17:00", ["a"]]]);
});

test("1.21: lines run back to back, with the same or different staff", () => {
  // a is busy 10:00-11:00 local; a 60 + 60 visit at 09:00 needs b for the second hour.
  const bookings = [{ staffId: "a", start: at("2027-03-10T16:00Z"), end: at("2027-03-10T17:00Z") }];
  const lines = [{ staffIds: ["a"], durationMin: 60, bufferMin: 0 }, { staffIds: ["a", "b"], durationMin: 60, bufferMin: 0 }];
  assert.deepEqual(times(getSlots(input({ lines, bookings, staffHours: both }))), ["15:00"]);
  const plans = plansAt(input({ lines, bookings, staffHours: both }), at("2027-03-10T15:00Z"));
  assert.deepEqual(plans.map((p) => p.map((l) => l.staffId)), [["a", "b"]]);
  assert.equal(plans[0][1].start.toISOString(), "2027-03-10T16:00:00.000Z");
  // Only a can do the second service: no slot at all that day except none.
  const onlyA = [lines[0], { ...lines[1], staffIds: ["a"] }];
  assert.deepEqual(times(getSlots(input({ lines: onlyA, bookings, staffHours: both }))), []);
});

test("1.16: an add-on goes to whoever does its main line", () => {
  const lines = [{ staffIds: ["a", "b"], durationMin: 60, bufferMin: 0 }, { staffIds: ["a", "b"], durationMin: 60, bufferMin: 0, sameAs: 0 }];
  const bookings = [{ staffId: "b", start: at("2027-03-10T16:00Z"), end: at("2027-03-10T17:00Z") }];
  const plans = plansAt(input({ lines, bookings, staffHours: both }), at("2027-03-10T15:00Z"));
  assert.deepEqual(plans.map((p) => p.map((l) => l.staffId)), [["a", "a"]]); // never a then b
});

test("1.18: a slot needs a free unit of every resource", () => {
  const room = (busy) => ({ units: 2, busy });
  const used = (unit, s, e) => ({ unit, start: at(s), end: at(e) });
  const lines = (busy) => [{ staffIds: ["a"], durationMin: 60, bufferMin: 0, resources: [room(busy)] }];
  assert.equal(getSlots(input({ lines: lines([used(0, "2027-03-10T15:00Z", "2027-03-10T16:00Z")]) })).length, 3);
  const full = [used(0, "2027-03-10T15:00Z", "2027-03-10T16:00Z"), used(1, "2027-03-10T15:30Z", "2027-03-10T16:30Z")];
  assert.deepEqual(times(getSlots(input({ lines: lines(full) }))), ["16:00", "17:00"]); // unit 0 is free again at 16:00Z
});

test("plansAt ranks any-staff by fewest bookings and returns [] off the grid", () => {
  const lines = [{ staffIds: ["a", "b"], durationMin: 60, bufferMin: 0 }];
  const bookings = [{ staffId: "a", start: at("2027-03-10T17:00Z"), end: at("2027-03-10T18:00Z") }];
  assert.deepEqual(plansAt(input({ lines, bookings, staffHours: both }), at("2027-03-10T15:00Z")).map((p) => p[0].staffId), ["b", "a"]);
  assert.deepEqual(plansAt(input({ lines, staffHours: both }), at("2027-03-10T15:30Z")), []);
});

test("1.17: bundle price splits in proportion, cents add up", () => {
  assert.deepEqual(splitPrice(100, [60, 40]), [60, 40]);
  assert.deepEqual(splitPrice(100, [1, 1, 1]), [33.33, 33.33, 33.34]);
  assert.deepEqual(splitPrice(50, [0, 0]), [25, 25]);
  assert.equal(splitPrice(99.99, [30, 45, 25]).reduce((a, b) => a + b, 0).toFixed(2), "99.99");
});

test("isPastBookingDay flips at next-day midnight in the salon timezone", () => {
  const tz = "Asia/Colombo"; // UTC+05:30
  const start = at("2026-12-10T18:00:00+05:30");
  assert.equal(isPastBookingDay(start, tz, at("2026-12-10T23:59:59+05:30")), false);
  assert.equal(isPastBookingDay(start, tz, at("2026-12-11T00:00:00+05:30")), true);
  // Same UTC instant is still Dec 10 in UTC, so Asia/Colombo flips 5.5 hours earlier.
  assert.equal(isPastBookingDay(start, "UTC", at("2026-12-10T18:30:00Z")), false);
  assert.equal(isPastBookingDay(start, tz, at("2026-12-10T18:30:00Z")), true);
});

test("isStatusBlockedByExpiry blocks proceeding or reopening past-day bookings", () => {
  assert.equal(isStatusBlockedByExpiry("booked", "arrived", false), false);
  assert.equal(isStatusBlockedByExpiry("booked", "arrived", true), true);
  assert.equal(isStatusBlockedByExpiry("booked", "confirmed", true), true);
  assert.equal(isStatusBlockedByExpiry("confirmed", "arrived", true), true);
  assert.equal(isStatusBlockedByExpiry("booked", "cancelled", true), false);
  assert.equal(isStatusBlockedByExpiry("confirmed", "no_show", true), false);
  assert.equal(isStatusBlockedByExpiry("cancelled", "confirmed", true), true);
  assert.equal(isStatusBlockedByExpiry("completed", "confirmed", true), true);
  assert.equal(isStatusBlockedByExpiry("no_show", "confirmed", true), true);
  assert.equal(isStatusBlockedByExpiry("arrived", "in_service", true), false);
  assert.equal(isStatusBlockedByExpiry("in_service", "completed", true), false);
});
