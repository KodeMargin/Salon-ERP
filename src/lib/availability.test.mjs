import { test } from "node:test";
import assert from "node:assert/strict";
import { getSlots, rankStaff } from "./availability.ts";

const all = (start, end) => [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, start, end }));
const at = (iso) => new Date(iso);

/** Chicago salon, 60-min service on a 60-min grid, open 09:00–12:00 every day, one stylist "a". */
const input = (over = {}) => ({
  timezone: "America/Chicago",
  slotIntervalMin: 60,
  minNoticeMin: 0,
  maxAdvanceDays: 60,
  bufferMin: 0,
  durationMin: 60,
  staffIds: ["a"],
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
