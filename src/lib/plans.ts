// 1.06 plan limits and 1.07 feature flags. No imports: tests may load this file directly.
// Feature catalog now lives in src/lib/features.ts.

/** A plan limit hit in the DB (plan_limit_* triggers, SQLSTATE PL001) as a form error; anything else is rethrown. */
export function planLimit(e: unknown) {
  const err = e as { code?: string; message?: string };
  if (err.code === "PL001") return { error: err.message! };
  throw e;
}
