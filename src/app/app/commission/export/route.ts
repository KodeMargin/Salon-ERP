import type { NextRequest } from "next/server";
import { requireFeaturePermission } from "@/lib/auth/server";
import { csvResponse } from "@/lib/csv";
import { withUser } from "@/lib/db";
import { formatDateTime } from "@/lib/format";
import { commissionReport, reportFilter } from "../data";

/** 1.58: the commission and tips report as CSV, same filters as the page. One staff member also gets their lines and tips. */
export async function GET(req: NextRequest) {
  const { user, tenant } = await requireFeaturePermission("commission", "commission:manage");
  const f = reportFilter(Object.fromEntries(req.nextUrl.searchParams), tenant.timezone);
  const { staff, lines, tipLines } = await withUser(user.id, (c) => commissionReport(c, tenant.id, tenant.timezone, f));
  const rows: unknown[][] = [
    ["staff", "from", "to", "services", "service_sales", "retail_sales", "commission", "tips", "total_pay"],
    ...staff.map((s) => [s.name, f.from, f.to, s.services, s.service_sales, s.retail_sales, s.commission, s.tips, (Number(s.commission) + Number(s.tips)).toFixed(2)]),
  ];
  if (lines.length) {
    rows.push([], ["date", "invoice", "kind", "item", "quantity", "sales", "commission"],
      ...lines.map((l) => [formatDateTime(l.created_at, tenant.timezone), l.number, l.kind, l.name, l.quantity, l.net, l.commission]));
  }
  if (tipLines.length) {
    rows.push([], ["date", "invoice", "tip"],
      ...tipLines.map((t) => [formatDateTime(t.created_at, tenant.timezone), t.number, t.amount]));
  }
  return csvResponse(`${tenant.slug}-commission-${f.from}-to-${f.to}.csv`, rows);
}
