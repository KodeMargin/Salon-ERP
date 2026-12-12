import Link from "next/link";
import { cn } from "cn";
import { SelectField } from "@/components/action-form";
import { ColumnChart } from "@/components/column-chart";
import { Panel, Segmented, StickyHead } from "@/components/page-header";
import { Button, buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { addDays, localDate } from "@/lib/availability";
import { formatDate, formatDay, formatPrice } from "@/lib/format";
import { PrintButton } from "../pos/sales/[id]/print-button";
import { formatters, loadReport, monthName, NUMERIC, REPORTS, type Section, utc } from "./data";

const input = "h-9 rounded-lg border border-input bg-card shadow-[0_1px_2px_rgb(60_20_30/0.04)] px-3 text-sm";
/**
 * §11 reports (1.71-1.78). Read top-down: what the report answers, its headline figures, then a card per table
 * (with a trend chart or share bars where they help). One filter bar; each report exports as CSV or prints (print/route.ts).
 */
export default async function ReportsPage({ searchParams }: PageProps<"/app/reports">) {
  const { tenant, can, hasFeature, tab, report, f, sections, kpis, staff, staffName } = await loadReport(await searchParams);
  const currency = tenant.currency.trim();
  const { show, head, total, figure } = formatters(currency);

  // Quick periods, in the salon's own calendar. The custom From/To form below covers anything else.
  const today = localDate(new Date(), tenant.timezone);
  const month1 = `${today.slice(0, 8)}01`;
  const monday = addDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7));
  const lastMonthEnd = addDays(month1, -1);
  const presets = [
    { label: "Today", from: today, to: today },
    { label: "This week", from: monday, to: today },
    { label: "This month", from: month1, to: today },
    { label: "Last month", from: `${lastMonthEnd.slice(0, 8)}01`, to: lastMonthEnd },
    { label: "Last 30 days", from: addDays(today, -29), to: today },
    { label: "This year", from: `${today.slice(0, 5)}01-01`, to: today },
  ];
  const staffParam: Record<string, string> = f.staff ? { staff: f.staff } : {};
  const period = { from: f.from, to: f.to, ...staffParam };
  const tabs = Object.keys(REPORTS).filter((k) => can(REPORTS[k].perm) && (!REPORTS[k].feature || hasFeature(REPORTS[k].feature!)))
    .map((k) => ({ href: `/app/reports?${new URLSearchParams({ tab: k, ...period })}`, label: REPORTS[k].label, active: k === tab }));

  /** The trend column over every day of the period (days without sales are 0), or by month past two months. */
  const trend = (s: Section) => {
    const byDay = new Map(s.rows.map((r) => [String(r.day), Number(r[s.trend!] ?? 0)]));
    const days: string[] = [];
    for (let d = f.from; d <= f.to; d = addDays(d, 1)) days.push(d);
    const monthly = days.length > 62;
    const totals = new Map<string, number>();
    for (const d of days) {
      const k = monthly ? d.slice(0, 7) : d;
      totals.set(k, (totals.get(k) ?? 0) + (byDay.get(d) ?? 0));
    }
    return {
      unit: monthly ? "Month" : "Day",
      data: [...totals].map(([k, value]) => ({
        label: monthly ? monthName(k) : formatDay(k),
        tick: monthly ? utc(`${k}-01`, { month: "short" }) : utc(k, { day: "numeric", month: "short" }),
        value, display: formatPrice(value, currency),
      })),
    };
  };

  return (
    <div className="grid gap-3">
      {/* Controls in two rows: which report (and its exports), then which period; they stay put while the report scrolls. */}
      <StickyHead className="gap-3 md:p-4">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h1 className="font-heading text-2xl leading-none font-medium tracking-tight">Reports</h1>
          <Segmented label="Reports" options={tabs} />
          <div className="ml-auto flex gap-2">
            <Link href={`/app/reports/export?${new URLSearchParams({ tab, ...period })}`} title="Opens in Excel" className={buttonVariants({ variant: "outline" })}>Export CSV</Link>
            <PrintButton href={`/app/reports/print?${new URLSearchParams({ tab, ...period })}`} />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
          <Segmented label="Period" options={presets.map((p) => ({
            href: `/app/reports?${new URLSearchParams({ tab, from: p.from, to: p.to, ...staffParam })}`,
            label: p.label, active: p.from === f.from && p.to === f.to,
          }))} />
          <form className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="tab" value={tab} />
            <input type="date" name="from" aria-label="From" defaultValue={f.from} className={input} />
            <span aria-hidden className="text-muted-foreground">-</span>
            <input type="date" name="to" aria-label="To" defaultValue={f.to} className={input} />
            {report.staff && (
              <SelectField label="Staff" hideLabel name="staff" defaultValue={f.staff ?? ""} className="min-w-44 gap-0"
                options={[{ value: "", label: "Everyone" }, ...staff.map((s) => ({ value: s.id, label: s.name }))]} />
            )}
            <Button type="submit" className="h-9 px-4">Apply</Button>
          </form>
        </div>
      </StickyHead>

      <div className="grid gap-3">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-1 pt-1">
          <h2 className="font-heading text-xl font-medium tracking-tight">{report.label}</h2>
          <p className="text-sm text-muted-foreground">{report.about}</p>
          <p className="ml-auto text-sm font-medium tabular-nums">
            {f.from === f.to ? formatDate(f.from) : `${formatDate(f.from)} - ${formatDate(f.to)}`}{staffName && ` · ${staffName}`}
          </p>
        </div>

        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {kpis.map((k, i) => (
            <div key={k.label} className={cn("grid content-start gap-1.5 rounded-xl px-4 py-3", i === 0 ? "surface-brand" : "bg-card shadow-panel")}>
              <dt className={cn("text-xs", i === 0 ? "text-primary-foreground/75" : "text-muted-foreground")}>{k.label}</dt>
              <dd className="truncate font-heading text-2xl leading-none font-medium tracking-tight tabular-nums" title={figure(k)}>{figure(k)}</dd>
              {k.hint && <dd className={cn("truncate text-xs", i === 0 ? "text-primary-foreground/70" : "text-muted-foreground")}>{k.hint}</dd>}
            </div>
          ))}
        </dl>

        {/* Masonry: cards flow into the shorter column, so an odd one doesn't leave half a row empty; wide ones span both. */}
        <div className="gap-3 xl:columns-2 *:mb-3 *:break-inside-avoid">
          {sections.map((s) => {
            const barMax = s.bar ? Math.max(...s.rows.map((r) => Number(r[s.bar!] ?? 0)), 0) : 0;
            const t = s.trend && s.rows.length > 0 ? trend(s) : null;
            // xl: the chart beside its table, when the table is narrow enough to share the row (day end's has 7 columns).
            const side = !!t && s.cols.length <= 5;
            return (
              <Panel key={s.title} className={cn("grid content-start gap-3 p-4 md:p-5", s.wide && "[column-span:all]")}>
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                  <h3 className="font-medium">{s.title}</h3>
                  {s.note && <p className="text-xs text-muted-foreground">{s.note}</p>}
                </div>
                <div className={cn("grid gap-3", side && "xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:items-start xl:gap-6")}>
                {t && <ColumnChart title={s.title} data={t.data} unit={t.unit} highlight="peak" table={false} height={side ? 180 : 120} />}
                {s.rows.length === 0 ? <p className="rounded-lg bg-muted/50 px-4 py-3 text-sm text-muted-foreground">Nothing in this period.</p> : (
                  // Beside the chart, a long period's rows scroll inside the chart's height (the print view shows them all).
                  <div className={cn(side && "xl:max-h-64 xl:overflow-y-auto")}>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        {s.cols.map((c) => <TableHead key={c.key} className={NUMERIC.has(c.kind ?? "") ? "text-right" : ""}>{head(c)}</TableHead>)}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {s.rows.map((r, j) => {
                        const v = s.bar ? Math.max(Number(r[s.bar] ?? 0), 0) : 0;
                        return (
                          <TableRow key={j}>
                            {s.cols.map((c, i) => (
                              <TableCell key={c.key} className={NUMERIC.has(c.kind ?? "") ? "text-right tabular-nums" : ""}>
                                {i === 0 && s.bar ? (
                                  // The row's share of the bar column, the largest in the brand colour: the ranking at a glance.
                                  <span className="grid min-w-36 gap-1.5">
                                    {show(c, r[c.key])}
                                    <span aria-hidden className="h-1.5 rounded-full bg-muted">
                                      <span className={cn("block h-full rounded-full", barMax > 0 && v === barMax ? "bg-brand" : "bg-foreground/20")}
                                        style={{ width: `${barMax > 0 ? (v / barMax) * 100 : 0}%` }} />
                                    </span>
                                  </span>
                                ) : show(c, r[c.key])}
                              </TableCell>
                            ))}
                          </TableRow>
                        );
                      })}
                      {s.total && s.rows.length > 1 && (
                        <TableRow className="bg-muted/50 font-medium hover:bg-muted/50">
                          {s.cols.map((c, i) => (
                            <TableCell key={c.key} className={i ? "text-right tabular-nums" : ""}>
                              {total(s, c, i)}
                            </TableCell>
                          ))}
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                  </div>
                )}
                </div>
              </Panel>
            );
          })}
        </div>
      </div>
    </div>
  );
}
