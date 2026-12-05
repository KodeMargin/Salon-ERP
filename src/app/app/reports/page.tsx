import Link from "next/link";
import { SelectField } from "@/components/action-form";
import { PageHeader, Panel, Segmented } from "@/components/page-header";
import { Button, buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requirePermission } from "@/lib/auth/server";
import { withUser } from "@/lib/db";
import { formatDate } from "@/lib/format";
import { reportFilter } from "../commission/data";
import { PrintButton } from "../pos/sales/[id]/print-button";
import { type Col, pickReport, REPORTS } from "./data";

const input = "h-9 rounded-lg border border-input bg-card px-3 text-sm";
// 1.78 PDF: printing (or "Save as PDF") prints only the report, landscape, with every column on the page:
// on screen wide tables scroll sideways, on paper they shrink to fit and their headers wrap.
const PRINT = `@media print {
  @page { size: A4 landscape; margin: 10mm; }
  body * { visibility: hidden; }
  #report, #report * { visibility: visible; }
  #report { position: absolute; left: 0; top: 0; width: 100%; font-size: 10px; }
  #report [data-slot=table-container] { overflow: visible; }
  #report table { font-size: 10px; table-layout: auto; }
  #report th, #report td { white-space: normal; padding: 3px 4px; height: auto; }
  #report tr { break-inside: avoid; }
}`;
const TOTALLED = new Set(["money", "hours", "count"]);

/** §11 reports (1.71–1.78): one filter bar, one tab per report, each exported as CSV or printed. */
export default async function ReportsPage({ searchParams }: PageProps<"/app/reports">) {
  const { user, tenant, can } = await requirePermission("reports:view");
  const sp = await searchParams;
  const tab = pickReport(sp.tab, can);
  const report = REPORTS[tab];
  const f = reportFilter(sp, tenant.timezone);
  if (!report.staff) f.staff = null;
  const { sections, staff } = await withUser(user.id, async (db) => ({
    sections: await report.run({ db, tenantId: tenant.id, timezone: tenant.timezone, f, can }),
    staff: report.staff ? (await db.query("select id, name from staff where tenant_id = $1 order by sort_order, name", [tenant.id])).rows : [],
  }));

  // Money columns name the currency in their header; cells are plain amounts with the currency's decimals.
  const currency = tenant.currency.trim();
  const digits = new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits;
  const amount = new Intl.NumberFormat("en", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const head = (col: Col) => (col.kind === "money" ? `${col.label} (${currency})` : col.label);
  const show = (col: Col, v: unknown) => {
    if (v == null) return "–";
    if (col.kind === "money") return amount.format(Number(v));
    if (col.kind === "pct") return `${(Number(v) * 100).toFixed(1)}%`;
    if (col.kind === "hours") return `${Number(v).toFixed(1)} h`;
    return String(v);
  };
  const period = { from: f.from, to: f.to, ...(f.staff && { staff: f.staff }) };
  const tabs = Object.keys(REPORTS).filter((k) => can(REPORTS[k].perm))
    .map((k) => ({ href: `/app/reports?${new URLSearchParams({ tab: k, ...period })}`, label: REPORTS[k].label, active: k === tab }));
  const staffName = staff.find((s) => s.id === f.staff)?.name;

  return (
    <Panel className="grid gap-4">
      <style>{PRINT}</style>
      <PageHeader title="Reports" description="Pick a period; every report can be downloaded as CSV (opens in Excel) or printed and saved as PDF.">
        <Link href={`/app/reports/export?${new URLSearchParams({ tab, ...period })}`} className={buttonVariants({ variant: "outline" })}>Export CSV</Link>
        <PrintButton />
      </PageHeader>
      <Segmented label="Reports" options={tabs} />
      <form className="flex flex-wrap items-end gap-2 text-sm">
        <input type="hidden" name="tab" value={tab} />
        <label className="grid gap-1">From<input type="date" name="from" defaultValue={f.from} className={input} /></label>
        <label className="grid gap-1">To<input type="date" name="to" defaultValue={f.to} className={input} /></label>
        {report.staff && (
          <SelectField label="Staff" name="staff" defaultValue={f.staff ?? ""} className="min-w-48"
            options={[{ value: "", label: "Everyone" }, ...staff.map((s) => ({ value: s.id, label: s.name }))]} />
        )}
        <Button type="submit" variant="outline">Show</Button>
      </form>

      <div id="report" className="grid gap-6">
        <h2 className="font-heading text-xl">
          {report.label} · {formatDate(f.from)} – {formatDate(f.to)}{staffName && ` · ${staffName}`}
        </h2>
        {sections.map((s) => (
          <section key={s.title} className="grid gap-2">
            <h3 className="font-medium">{s.title}</h3>
            {s.note && <p className="text-sm text-muted-foreground">{s.note}</p>}
            {s.rows.length === 0 ? <p className="text-sm text-muted-foreground">Nothing in this period.</p> : (
              <Table>
                <TableHeader>
                  <TableRow>
                    {s.cols.map((c, i) => <TableHead key={c.key} className={i && c.kind ? "text-right" : ""}>{head(c)}</TableHead>)}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {s.rows.map((r, j) => (
                    <TableRow key={j}>
                      {s.cols.map((c, i) => <TableCell key={c.key} className={i && c.kind ? "text-right tabular-nums" : ""}>{show(c, r[c.key])}</TableCell>)}
                    </TableRow>
                  ))}
                  {s.total && s.rows.length > 1 && (
                    <TableRow className="font-medium">
                      {s.cols.map((c, i) => (
                        <TableCell key={c.key} className={i ? "text-right tabular-nums" : ""}>
                          {i === 0 ? "Total" : TOTALLED.has(c.kind ?? "") ? show(c, s.rows.reduce((a, r) => a + Number(r[c.key] ?? 0), 0)) : ""}
                        </TableCell>
                      ))}
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            )}
          </section>
        ))}
      </div>
    </Panel>
  );
}
