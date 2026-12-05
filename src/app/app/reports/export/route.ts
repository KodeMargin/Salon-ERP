import type { NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth/server";
import { csvResponse } from "@/lib/csv";
import { withUser } from "@/lib/db";
import { reportFilter } from "../../commission/data";
import { pickReport, REPORTS } from "../data";

/** 1.78: the report on screen as CSV, same tab and filters. Each section is a title row, a header row and its rows. */
export async function GET(req: NextRequest) {
  const { user, tenant, can } = await requirePermission("reports:view");
  const sp = Object.fromEntries(req.nextUrl.searchParams);
  const tab = pickReport(sp.tab, can);
  const report = REPORTS[tab];
  const f = reportFilter(sp, tenant.timezone);
  if (!report.staff) f.staff = null;
  const sections = await withUser(user.id, (db) => report.run({ db, tenantId: tenant.id, timezone: tenant.timezone, f, can }));
  const rows = sections.flatMap((s, i) => [
    ...(i ? [[]] : []), [s.title], s.cols.map((c) => (c.kind === "money" ? `${c.label} (${tenant.currency.trim()})` : c.label)), ...s.rows.map((r) => s.cols.map((c) => r[c.key])),
  ]);
  return csvResponse(`${tenant.slug}-${tab}-${f.from}-to-${f.to}.csv`, rows);
}
