// Checkout maths (1.44 discounts, 1.45 tax). Every amount is in cents, an integer, so nothing drifts.
// Shared by the cart (a preview) and the checkout action (what's saved). No imports: `node --test` loads this file directly.

/** pct: 0-100. fixed: cents. */
export type Discount = { kind: "pct" | "fixed"; value: number };
/** noDiscount: gift cards are sold at face value, so no discount reaches them. */
export type PriceLine = { unit: number; quantity: number; taxRate: number; discount?: Discount | null; noDiscount?: boolean };
export type PricedLine = { gross: number; discount: number; tax: number; total: number };

export const toCents = (s: string | number) => Math.round(Number(s) * 100);
export const fromCents = (c: number) => (c / 100).toFixed(2);
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/** "10%" → 10 percent, "5" or "5.50" → that amount off, "" → none, anything else → undefined (invalid). */
export function parseDiscount(s: string): Discount | null | undefined {
  const t = s.trim();
  if (!t) return null;
  const m = /^(\d{1,8}(?:\.\d{1,2})?)\s*(%?)$/.exec(t);
  if (!m) return undefined;
  if (m[2]) return Number(m[1]) <= 100 ? { kind: "pct", value: Number(m[1]) } : undefined;
  return { kind: "fixed", value: toCents(m[1]) };
}

const off = (amount: number, d?: Discount | null) =>
  !d ? 0 : Math.min(amount, d.kind === "pct" ? Math.round((amount * d.value) / 100) : d.value);

/** Splits `amount` cents over `weights` in proportion (largest remainder), so the parts add up exactly and none exceeds its weight. */
export function spread(amount: number, weights: number[]): number[] {
  const total = sum(weights);
  if (!total) return weights.map(() => 0);
  const exact = weights.map((w) => (amount * w) / total);
  const out = exact.map(Math.floor);
  const order = exact.map((x, i) => [x - out[i], i] as const).sort((a, b) => b[0] - a[0]);
  for (let k = 0; k < amount - sum(out); k++) out[order[k][1]]++;
  return out;
}

/**
 * Prices a sale: each line's own discount, then the bill discount shared over the lines in proportion to what's left,
 * then tax per line, rounded per line. Inclusive: tax is worked out of the price. Exclusive: tax is added on top.
 */
export function priceSale(lines: PriceLine[], bill: Discount | null, inclusive: boolean) {
  const gross = lines.map((l) => l.unit * l.quantity);
  const own = lines.map((l, i) => (l.noDiscount ? 0 : off(gross[i], l.discount)));
  const base = lines.map((l, i) => (l.noDiscount ? 0 : gross[i] - own[i]));
  const share = spread(off(sum(base), bill), base);
  const priced: PricedLine[] = lines.map((l, i) => {
    const net = gross[i] - own[i] - share[i];
    const tax = Math.round(inclusive ? (net * l.taxRate) / (100 + l.taxRate) : (net * l.taxRate) / 100);
    return { gross: gross[i], discount: own[i] + share[i], tax, total: inclusive ? net : net + tax };
  });
  return {
    lines: priced,
    subtotal: sum(gross),
    discount: sum(priced.map((l) => l.discount)),
    tax: sum(priced.map((l) => l.tax)),
    total: sum(priced.map((l) => l.total)),
    /** What discounts may apply to: the lines that aren't gift cards. */
    discountable: sum(lines.map((l, i) => (l.noDiscount ? 0 : gross[i]))),
  };
}

/**
 * 1.46: payments against `due` cents. Only cash may go over, and the difference is change: it's taken off the cash rows
 * (last first) so only what's due is recorded. A string is the reason they can't be taken.
 */
export function settle<P extends { method: string; amount: number }>(pays: P[], due: number): { pays: (P & { tendered?: number })[]; change: number } | string {
  if (pays.some((p) => p.amount <= 0)) return "Each payment needs an amount above zero.";
  const change = sum(pays.map((p) => p.amount)) - due;
  if (change <= 0) return { pays, change: 0 };
  if (sum(pays.filter((p) => p.method === "cash").map((p) => p.amount)) < change) return "The payments are more than the amount due.";
  let left = change;
  const out: (P & { tendered?: number })[] = pays.map((p) => ({ ...p }));
  for (const p of out.toReversed()) {
    if (p.method !== "cash" || !left) continue;
    const take = Math.min(p.amount, left);
    // What was handed over, for the receipt's "Cash received" and "Change".
    // ponytail: a cash payment that is all change (dropped below) leaves no trace; only odd splits like cash 100 + card 300 for 300 do that.
    if (take < p.amount) p.tendered = p.amount;
    p.amount -= take;
    left -= take;
  }
  return { pays: out.filter((p) => p.amount > 0), change };
}

/** 1.44: the sale's discount is above the salon's limit (percent of the discountable amount). null = no limit. */
export const overLimit = (p: { discount: number; discountable: number }, limitPct: number | null) =>
  limitPct !== null && p.discount * 100 > limitPct * p.discountable;

/**
 * Round amounts a customer is likely to hand over in cash for `due` cents: the next round figure or note up, at most
 * three, largest kept (7350 → 7500, 8000, 10000; 7000 → 10000). The cashier can still type any amount.
 */
export function tenderOptions(due: number) {
  if (due <= 0) return [];
  const steps = [1, 5, 10, 20, 50, 100, 500, 1000, 5000, 10000].map((s) => s * 100);
  return [...new Set(steps.map((s) => Math.ceil(due / s) * s))].filter((v) => v > due && v <= due * 2.5).sort((a, b) => a - b).slice(-3);
}
