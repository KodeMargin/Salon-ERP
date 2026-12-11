// Slot availability engine (spec §6). Pure: no DB, no clock, no server time zone.
// Local times ("HH:MM" + a salon-local date) become UTC instants per date through TZDate, so DST is handled.
// Kept free of "@/" imports so `node --test` and scripts can load it directly.
import { TZDate } from "@date-fns/tz";

export type Range = { weekday: number; start: string; end: string }; // "HH:MM", weekday 0 = Sunday
/** bufferMin: the booking's own clean-up time (its service's, else the salon's). Time off and blocks have none. */
export type Busy = { staffId: string; start: Date; end: Date; bufferMin?: number };
export type Slot = { start: Date; staffIds: string[] }; // staffIds: who can take the first line at that time

/** A resource the line's service needs (1.18): `units` interchangeable units, and what each unit already holds. */
export type ResourceNeed = { units: number; busy: { unit: number; start: Date; end: Date }[] };

/** One service line of the visit. Lines run back to back, in order. */
export type Line = {
  staffIds: string[]; // candidates in display order: active, can do the service (or the one picked)
  durationMin: number;
  durations?: Record<string, number>; // per staff member, from their level (1.15)
  bufferMin: number;
  sameAs?: number; // an add-on (1.16): done by whoever does line `sameAs`
  resources?: ResourceNeed[];
};

export type AvailabilityInput = {
  timezone: string;
  slotIntervalMin: number;
  minNoticeMin: number;
  maxAdvanceDays: number;
  lines: Line[];
  businessHours: Range[];
  staffHours: (Range & { staffId: string })[];
  timeOff: Busy[]; // time off and blocked time (1.24)
  bookings: Busy[]; // every status but cancelled / no_show
  closures: string[]; // "YYYY-MM-DD"
  date: string; // salon-local "YYYY-MM-DD"
  now: Date;
};

/** Who does each line, and when. */
export type Plan = { staffId: string; start: Date; end: Date }[];

const MIN = 60_000;
const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Salon-local date + minutes after midnight → UTC instant (24:00 rolls to the next day). */
export function localToUtc(date: string, min: number, timezone: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(+new TZDate(y, m - 1, d, Math.floor(min / 60), min % 60, timezone));
}

/** Today's date in the salon's zone, "YYYY-MM-DD". */
export const localDate = (at: Date, timezone: string) => at.toLocaleDateString("en-CA", { timeZone: timezone });

/** "YYYY-MM-DD" + n days (calendar arithmetic, zone-free). */
export const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

const weekdayOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

/** The line's length for this staff member, in minutes. */
export const durationOf = (line: Line, staffId: string) => line.durations?.[staffId] ?? line.durationMin;

type Win = [number, number]; // epoch ms, [start, end)

function intersect(a: Win[], b: Win[]): Win[] {
  const out: Win[] = [];
  for (const [s1, e1] of a) for (const [s2, e2] of b) {
    const s = Math.max(s1, s2), e = Math.min(e1, e2);
    if (e > s) out.push([s, e]);
  }
  return out.sort((x, y) => x[0] - y[0]);
}

/** The day's working windows and busy times per staff member, and a check that a line fits. */
function prepare(input: AvailabilityInput) {
  const { timezone: tz, date } = input;
  const weekday = weekdayOf(date);
  const toWins = (rs: Range[]) =>
    rs.filter((r) => r.weekday === weekday).map((r): Win => [+localToUtc(date, minutes(r.start), tz), +localToUtc(date, minutes(r.end), tz)]);
  const open = toWins(input.businessHours);
  const staff = new Set(input.lines.flatMap((l) => l.staffIds));
  const working = new Map<string, Win[]>();
  for (const id of staff) working.set(id, intersect(toWins(input.staffHours.filter((h) => h.staffId === id)), open));
  // pad: null = time off (never padded); a number = the booking's buffer, raised to the new line's if that's longer.
  const busy = new Map<string, { s: number; e: number; pad: number | null }[]>();
  for (const id of staff) busy.set(id, [
    ...input.timeOff.filter((b) => b.staffId === id).map((b) => ({ s: +b.start, e: +b.end, pad: null })),
    ...input.bookings.filter((b) => b.staffId === id).map((b) => ({ s: +b.start, e: +b.end, pad: (b.bufferMin ?? 0) * MIN })),
  ]);

  /** [s, e) inside one working window, clear of time off and of bookings plus the larger of the two buffers. */
  const fits = (staffId: string, s: number, e: number, line: Line) => {
    const buf = line.bufferMin * MIN;
    return (working.get(staffId) ?? []).some(([ws, we]) => s >= ws && e <= we)
      && (busy.get(staffId) ?? []).every((b) => {
        const p = b.pad === null ? 0 : Math.max(b.pad, buf);
        return e <= b.s - p || s >= b.e + p;
      })
      && (line.resources ?? []).every((r) => Array.from({ length: r.units }, (_, u) => u)
        .some((u) => r.busy.every((x) => x.unit !== u || e <= +x.start || s >= +x.end)));
  };
  return { working, fits };
}

/** Ways to place lines i… from t on, given who took the earlier lines. Stops after `limit` plans. */
function place(input: AvailabilityInput, fits: ReturnType<typeof prepare>["fits"], order: string[][], i: number, t: number, acc: Plan, out: Plan[], limit: number) {
  if (out.length >= limit) return;
  if (i === input.lines.length) { out.push(acc); return; }
  const line = input.lines[i];
  const who = line.sameAs !== undefined ? [acc[line.sameAs].staffId].filter((id) => line.staffIds.includes(id)) : order[i];
  for (const staffId of who) {
    const e = t + durationOf(line, staffId) * MIN;
    if (fits(staffId, t, e, line)) place(input, fits, order, i + 1, e, [...acc, { staffId, start: new Date(t), end: new Date(e) }], out, limit);
    if (out.length >= limit) return;
  }
}

export function getSlots(input: AvailabilityInput): Slot[] {
  const { timezone: tz, date } = input;
  if (!input.lines.length || input.closures.includes(date)) return [];
  const today = localDate(input.now, tz);
  if (date < today || date > addDays(today, input.maxAdvanceDays)) return [];

  const { working, fits } = prepare(input);
  const step = input.slotIntervalMin * MIN;
  const earliest = +input.now + input.minNoticeMin * MIN;
  const first = input.lines[0];
  const order = input.lines.map((l) => l.staffIds);

  const byStart = new Map<number, string[]>();
  for (const staffId of first.staffIds) {
    const dur = durationOf(first, staffId) * MIN;
    // Slots sit on the interval grid of the working window, so times read 10:00, 10:15… even after an odd-length booking.
    for (const [ws, we] of working.get(staffId) ?? []) {
      for (let t = ws; t + dur <= we; t += step) {
        if (t < earliest || !fits(staffId, t, t + dur, first)) continue;
        const rest: Plan[] = [];
        place(input, fits, order, 1, t + dur, [{ staffId, start: new Date(t), end: new Date(t + dur) }], rest, 1);
        if (!rest.length) continue;
        const ids = byStart.get(t) ?? [];
        if (!ids.includes(staffId)) byStart.set(t, [...ids, staffId]);
      }
    }
  }
  return [...byStart].sort(([a], [b]) => a - b).map(([t, staffIds]) => ({ start: new Date(t), staffIds }));
}

/**
 * Every way to book the visit at `start` (UTC), best first, at most `limit`. [] = not available.
 * "Any available": each line's staff ordered by fewest bookings that salon-local day, ties in display order.
 * The first plan gets the booking; the rest are the retries if a parallel booking took it (23P01).
 */
export function plansAt(input: AvailabilityInput, start: Date, limit = 20): Plan[] {
  const slot = getSlots(input).find((s) => +s.start === +start);
  if (!slot) return [];
  const { fits } = prepare(input);
  const rank = (ids: string[]) => rankStaff(ids, input.bookings, input.date, input.timezone);
  const order = input.lines.map((l, i) => rank(i === 0 ? slot.staffIds : l.staffIds));
  const out: Plan[] = [];
  place(input, fits, order, 0, +start, [], out, limit);
  return out;
}

/** "Any available": the staff ordered by fewest bookings that salon-local day, ties in display order. */
export function rankStaff(staffIds: string[], bookings: Busy[], date: string, timezone: string): string[] {
  const count = (id: string) => bookings.filter((b) => b.staffId === id && localDate(b.start, timezone) === date).length;
  return staffIds.map((id, i) => ({ id, i, n: count(id) })).sort((a, b) => a.n - b.n || a.i - b.i).map((s) => s.id);
}

/** A bundle's price split across its lines in proportion to their own prices, in cents; the last line takes the rounding. */
export function splitPrice(total: number, prices: number[]): number[] {
  const cents = Math.round(total * 100);
  const sum = prices.reduce((a, b) => a + b, 0);
  const out = prices.map((p) => (sum ? Math.floor((cents * p) / sum) : Math.floor(cents / prices.length)));
  out[out.length - 1] += cents - out.reduce((a, b) => a + b, 0);
  return out.map((c) => c / 100);
}

const UPCOMING_STATUSES = new Set(["booked", "confirmed"]);

/** True once midnight after the booking's salon-local date has passed. */
export function isPastBookingDay(startAt: Date | string, timezone: string, now = new Date()): boolean {
  return localDate(new Date(startAt), timezone) < localDate(now, timezone);
}

/**
 * Past-day bookings can't be proceeded from booked/confirmed or reopened (from cancelled/completed/no_show back to confirmed).
 * Visits that already started (arrived/in_service) can still be finished.
 */
export function isStatusBlockedByExpiry(currentStatus: string, nextStatus: string, expired: boolean): boolean {
  if (!expired) return false;
  return currentStatus === "cancelled"
    || (UPCOMING_STATUSES.has(currentStatus) && nextStatus !== "cancelled" && nextStatus !== "no_show")
    || UPCOMING_STATUSES.has(nextStatus);
}
