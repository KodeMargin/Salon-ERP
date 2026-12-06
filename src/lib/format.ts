// ponytail: fixed "en" locale; add tenants.locale if a salon wants local number formats.
const priceFormats = new Map<string, Intl.NumberFormat>();

/** 25 → "$25", 12.5 → "$12.50", from → "from $25" (NFR-10: always the salon's currency). */
export function formatPrice(amount: number | string, currency: string, from = false) {
  const code = currency.trim(); // tenants.currency is char(3)
  let f = priceFormats.get(code);
  if (!f) priceFormats.set(code, (f = new Intl.NumberFormat("en", { style: "currency", currency: code, trailingZeroDisplay: "stripIfInteger" })));
  const s = f.format(Number(amount)); // pg returns numeric as a string
  return from ? `from ${s}` : s;
}

/** "2026-12-08" (a date, no zone) → "Tue, 8 Dec 2026". */
export const formatDate = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("en", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** "2026-12-08" → "Tue 8 Dec" (date strips). */
export const formatDay = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("en", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

/** An instant shown in the salon's zone: "9:30 AM". */
export const formatTime = (d: Date, tz: string) => d.toLocaleTimeString("en", { timeZone: tz, hour: "numeric", minute: "2-digit" });

/** An instant shown in the salon's zone: "Tue, 8 Dec 2026, 9:30 AM". */
export const formatDateTime = (d: Date, tz: string) =>
  d.toLocaleString("en", { timeZone: tz, weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

/** Local "YYYY-MM-DD HH:MM" pair → "Tue, 8 Dec 2026, 12:00-13:00", or a whole-day range when both are midnight. */
export function formatPeriod(start: string, end: string) {
  const [sd, st] = start.split(" "), [ed, et] = end.split(" ");
  if (st === "00:00" && et === "00:00") {
    const last = new Date(Date.parse(`${ed}T00:00:00Z`) - 864e5).toISOString().slice(0, 10); // end is the next midnight
    return sd === last ? formatDate(sd) : `${formatDate(sd)} - ${formatDate(last)}`;
  }
  return sd === ed ? `${formatDate(sd)}, ${st}-${et}` : `${formatDate(sd)} ${st} - ${formatDate(ed)} ${et}`;
}

/** Minutes → "7 h 30 min"; 0 → "0 min". */
export const formatHours = (min: number) => formatDuration(Math.round(min)) || "0 min";

/** Weekdays Monday first; the value stored is 0 = Sunday … 6 = Saturday. */
export const WEEK = [[1, "Monday"], [2, "Tuesday"], [3, "Wednesday"], [4, "Thursday"], [5, "Friday"], [6, "Saturday"], [0, "Sunday"]] as const;

/** 1 → "1 year's experience", 8 → "8 years' experience"; null when not given. */
export const formatExperience = (y: number | null | undefined) =>
  y == null ? null : y === 0 ? "New to the team" : `${y} year${y === 1 ? "'s" : "s'"} experience`;

/** 45 → "45 min", 90 → "1 h 30 min", 120 → "2 h". */
export function formatDuration(min: number) {
  const h = Math.floor(min / 60), m = min % 60;
  return [h && `${h} h`, m && `${m} min`].filter(Boolean).join(" ");
}

/** "GMT+5:30" for Asia/Colombo: the zone's offset right now (so it follows daylight saving). */
export const tzOffset = (zone: string) =>
  new Intl.DateTimeFormat("en", { timeZone: zone, timeZoneName: "shortOffset" }).formatToParts(new Date()).find((p) => p.type === "timeZoneName")!.value;

/** "Colombo" for Asia/Colombo, "Buenos Aires" for America/Argentina/Buenos_Aires. */
export const tzCity = (zone: string) => zone.slice(zone.lastIndexOf("/") + 1).replaceAll("_", " ");

/** Time zone picker options, "Asia/Colombo · GMT+5:30", so a wrong pick is obvious. `extra`: a saved zone Intl doesn't list. */
// ponytail: offsets are computed when called; module-level callers show the offset from server start until a restart (an hour off across a DST change)
export const tzOptions = (extra?: string) =>
  [...new Set([...(extra ? [extra] : []), ...Intl.supportedValuesOf("timeZone")])].sort()
    .map((z) => ({ value: z, label: `${z.replaceAll("_", " ")} · ${tzOffset(z)}` }));
