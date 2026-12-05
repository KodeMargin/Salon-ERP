// 1.06 plan limits and 1.07 feature flags. No imports: tests may load this file directly.

/** Features the platform can switch off per salon (tenants.flags; new salons get all of them). */
export const FLAGS = {
  data_import: "Import clients, services and products from CSV",
  pin_switching: "Shared front-desk device with PIN switching",
} as const;
export type Flag = keyof typeof FLAGS;

/** A plan limit hit in the DB (plan_limit_* triggers, SQLSTATE PL001) as a form error; anything else is rethrown. */
export function planLimit(e: unknown) {
  const err = e as { code?: string; message?: string };
  if (err.code === "PL001") return { error: err.message! };
  throw e;
}
