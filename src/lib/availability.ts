// Slot availability engine (spec §6). Pure: no DB, no clock, no server time zone.
// Local times ("HH:MM" + a salon-local date) become UTC instants per date through TZDate, so DST is handled.
// Kept free of "@/" imports so `node --test` and scripts can load it directly.
import { TZDate } from "@date-fns/tz";

export type Range = { weekday: number; start: string; end: string }; // "HH:MM", weekday 0 = Sunday
export type Busy = { staffId: string; start: Date; end: Date };
export type Slot = { start: Date; staffIds: string[] };

export type AvailabilityInput = {
  timezone: string;
  slotIntervalMin: number;
  minNoticeMin: number;
  maxAdvanceDays: number;
  bufferMin: number;
  durationMin: number;
  staffIds: string[]; // candidates: active, can do the service (or the one picked), in display order
  businessHours: Range[];
  staffHours: (Range & { staffId: string })[];
  timeOff: Busy[];
  bookings: Busy[]; // every status but cancelled / no_show
  closures: string[]; // "YYYY-MM-DD"
  date: string; // salon-local "YYYY-MM-DD"
  now: Date;
};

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

type Win = [number, number]; // epoch ms, [start, end)

function intersect(a: Win[], b: Win[]): Win[] {
  const out: Win[] = [];
  for (const [s1, e1] of a) for (const [s2, e2] of b) {
    const s = Math.max(s1, s2), e = Math.min(e1, e2);
    if (e > s) out.push([s, e]);
  }
  return out.sort((x, y) => x[0] - y[0]);
}

function subtract(wins: Win[], busy: Win[]): Win[] {
  let out = wins;
  for (const [bs, be] of busy) {
    out = out.flatMap(([s, e]): Win[] => {
      if (be <= s || bs >= e) return [[s, e]];
      return ([[s, bs], [be, e]] as Win[]).filter(([a, b]) => b > a);
    });
  }
  return out;
}

export function getSlots(input: AvailabilityInput): Slot[] {
  const { timezone: tz, date } = input;
  if (input.closures.includes(date)) return [];
  const today = localDate(input.now, tz);
  if (date < today || date > addDays(today, input.maxAdvanceDays)) return [];

  const weekday = weekdayOf(date);
  const toWins = (rs: Range[]) =>
    rs.filter((r) => r.weekday === weekday).map((r): Win => [+localToUtc(date, minutes(r.start), tz), +localToUtc(date, minutes(r.end), tz)]);
  const open = toWins(input.businessHours);
  const step = input.slotIntervalMin * MIN, dur = input.durationMin * MIN, buf = input.bufferMin * MIN;
  const earliest = +input.now + input.minNoticeMin * MIN;

  const byStart = new Map<number, string[]>();
  for (const staffId of input.staffIds) {
    const working = intersect(toWins(input.staffHours.filter((h) => h.staffId === staffId)), open);
    const busy: Win[] = [
      ...input.timeOff.filter((b) => b.staffId === staffId).map((b): Win => [+b.start, +b.end]),
      ...input.bookings.filter((b) => b.staffId === staffId).map((b): Win => [+b.start - buf, +b.end + buf]),
    ];
    for (const w of working) {
      const ws = w[0];
      // Slots sit on the interval grid of the working window, so times read 10:00, 10:15… even after an odd-length booking.
      for (const [fs, fe] of subtract([w], busy)) {
        for (let t = ws + Math.ceil((fs - ws) / step) * step; t + dur <= fe; t += step) {
          if (t < earliest) continue;
          const ids = byStart.get(t) ?? [];
          if (!ids.includes(staffId)) byStart.set(t, [...ids, staffId]);
        }
      }
    }
  }
  return [...byStart].sort(([a], [b]) => a - b).map(([t, staffIds]) => ({ start: new Date(t), staffIds }));
}

/**
 * "Any available": the slot's staff ordered by fewest bookings that salon-local day, ties in display order.
 * The first one gets the booking; the rest are the retries if a parallel booking took it (23P01).
 */
export function rankStaff(staffIds: string[], bookings: Busy[], date: string, timezone: string): string[] {
  const count = (id: string) => bookings.filter((b) => b.staffId === id && localDate(b.start, timezone) === date).length;
  return staffIds.map((id, i) => ({ id, i, n: count(id) })).sort((a, b) => a.n - b.n || a.i - b.i).map((s) => s.id);
}
