import type { NextRequest } from "next/server";
import { csvResponse } from "@/lib/csv";
import { loadReport, TOTALLED, type Col } from "../data";

const cell = (c: Col, v: unknown) => {
  if (v == null) return "";
  if (c.kind === "pct") return `${(Number(v) * 100).toFixed(1)}%`;
  if (c.kind === "hours") return Number(v).toFixed(1);
  if (c.kind === "money") return Number(v).toFixed(2);
  return v;
};

/** 1.78: the report on screen as CSV, same tab and filters. Each section is a title row, a header row, its rows and optional total. */
export async function GET(req: NextRequest) {
  const { tenant, tab, f, sections } = await loadReport(Object.fromEntries(req.nextUrl.searchParams));
  const rows = sections.flatMap((s, i) => [
    ...(i ? [[]] : []),
    [s.title],
    s.cols.map((c) => (c.kind === "money" ? `${c.label} (${tenant.currency.trim()})` : c.label)),
    ...s.rows.map((r) => s.cols.map((c) => cell(c, r[c.key]))),
    ...(s.total && s.rows.length > 1
      ? [s.cols.map((c, ci) => (ci === 0 ? "Total" : !c.noTotal && TOTALLED.has(c.kind ?? "") ? cell(c, s.rows.reduce((a, r) => a + Number(r[c.key] ?? 0), 0)) : ""))]
      : []),
  ]);
  return csvResponse(`${tenant.slug}-${tab}-${f.from}-to-${f.to}.csv`, rows);
}
