import type { NextRequest } from "next/server";
import { csvResponse } from "@/lib/csv";
import { loadReport } from "../data";

/** 1.78: the report on screen as CSV, same tab and filters. Each section is a title row, a header row and its rows. */
export async function GET(req: NextRequest) {
  const { tenant, tab, f, sections } = await loadReport(Object.fromEntries(req.nextUrl.searchParams));
  const rows = sections.flatMap((s, i) => [
    ...(i ? [[]] : []), [s.title], s.cols.map((c) => (c.kind === "money" ? `${c.label} (${tenant.currency.trim()})` : c.label)), ...s.rows.map((r) => s.cols.map((c) => r[c.key])),
  ]);
  return csvResponse(`${tenant.slug}-${tab}-${f.from}-to-${f.to}.csv`, rows);
}
