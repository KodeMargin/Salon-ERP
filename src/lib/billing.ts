// Salon billing rules for the platform admin (manual billing, spec 3.11). Dates are calendar days, "YYYY-MM-DD".
// No imports: the test loads this file directly.

const iso = (d: Date) => d.toISOString().slice(0, 10);

export const addDaysIso = (d: string, n: number) => iso(new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000));

/** Same day n months later, clamped to the month's end (Jan 31 + 1 month = Feb 28/29). */
export function addMonths(d: string, n: number) {
  const [y, m, day] = d.split("-").map(Number);
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return iso(new Date(Date.UTC(y, m - 1 + n, Math.min(day, last))));
}

/** A payment for `months` extends from paid_until if still running, else from the day it was paid. */
export const extendPaidUntil = (paidUntil: string | null, paidOn: string, months: number) =>
  addMonths(paidUntil && paidUntil >= paidOn ? paidUntil : paidOn, months);

export type BillingState = "trial" | "trial_ended" | "paid" | "due_soon" | "overdue" | "no_fee" | "paused" | "cancelled";

export const BILLING_LABEL: Record<BillingState, string> = {
  trial: "Trial", trial_ended: "Trial ended", paid: "Paid", due_soon: "Due soon", overdue: "Overdue",
  no_fee: "No fee", paused: "Paused", cancelled: "Cancelled",
};

/** Pill colours per state. */
export const BILLING_TONE: Record<BillingState, string> = {
  overdue: "bg-red-600 text-white", due_soon: "bg-orange-500 text-white", trial_ended: "bg-orange-500 text-white",
  trial: "bg-indigo-600 text-white", paid: "bg-lime-600 text-white", no_fee: "bg-zinc-200 text-zinc-800",
  paused: "bg-zinc-500 text-white", cancelled: "bg-zinc-500 text-white",
};

/** Where a salon stands. "Due soon" = paid period ends within 7 days. */
export function billingState(
  t: { status: string; paidUntil: string | null; trialEndsOn: string | null; monthlyFee: number },
  today: string,
): BillingState {
  if (t.status === "paused" || t.status === "cancelled") return t.status;
  if (t.status === "trial") return t.trialEndsOn && t.trialEndsOn < today ? "trial_ended" : "trial";
  if (t.monthlyFee <= 0) return "no_fee";
  if (!t.paidUntil || t.paidUntil < today) return "overdue";
  return t.paidUntil <= addDaysIso(today, 7) ? "due_soon" : "paid";
}
