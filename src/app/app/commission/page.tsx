import Link from "next/link";
import { SelectField } from "@/components/action-form";
import { PageHeader, Panel } from "@/components/page-header";
import { Button, buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireFeaturePermission } from "@/lib/auth/server";
import { addDays, localDate } from "@/lib/availability";
import { withUser } from "@/lib/db";
import { formatDate, formatDateTime, formatPrice } from "@/lib/format";
import { commissionReport, reportFilter } from "./data";

const input = "h-9 rounded-lg border border-input bg-card shadow-[0_1px_2px_rgb(60_20_30/0.04)] px-3 text-sm";
const sum = (rows: Record<string, string>[], k: string) => rows.reduce((a, r) => a + Number(r[k]), 0);

/** 1.58: commission and tips per staff member for any period, with a CSV export. */
export default async function CommissionPage({ searchParams }: PageProps<"/app/commission">) {
  const { user, tenant } = await requireFeaturePermission("commission", "commission:manage");
  const sp = await searchParams;
  const f = reportFilter(sp, tenant.timezone);
  const { staff, lines, tipLines, all } = await withUser(user.id, async (c) => ({
    ...(await commissionReport(c, tenant.id, tenant.timezone, f)),
    all: (await c.query("select id, name from staff where tenant_id = $1 order by sort_order, name", [tenant.id])).rows,
  }));
  const money = (v: string | number) => formatPrice(v, tenant.currency);
  const query = new URLSearchParams({ from: f.from, to: f.to, ...(f.staff && { staff: f.staff }) });
  const one = f.staff ? staff[0] : null;
  const today = localDate(new Date(), tenant.timezone);
  const month1 = `${today.slice(0, 8)}01`;
  const monday = addDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7));
  const lastMonthEnd = addDays(month1, -1);
  const presets = [
    { label: "This week", from: monday, to: today },
    { label: "Last week", from: addDays(monday, -7), to: addDays(monday, -1) },
    { label: "This month", from: month1, to: today },
    { label: "Last month", from: `${lastMonthEnd.slice(0, 8)}01`, to: lastMonthEnd },
  ];
  const allZeroCommission = staff.length > 0 && sum(staff, "commission") === 0;

  return (
    <Panel className="grid gap-4">
      <PageHeader title="Commission & tips" description={`${formatDate(f.from)} - ${formatDate(f.to)}. Sales after discounts and before tax; refunded lines and voided sales don't count.`}>
        <Link href={`/app/commission/export?${query}`} className={buttonVariants({ variant: "outline" })}>Export CSV</Link>
      </PageHeader>
      <div className="flex flex-wrap gap-1.5">
        {presets.map((p) => {
          const active = f.from === p.from && f.to === p.to;
          return (
            <Link key={p.label} href={`/app/commission?${new URLSearchParams({ from: p.from, to: p.to, ...(f.staff && { staff: f.staff }) })}`}
              className={buttonVariants({ variant: active ? "default" : "outline", size: "xs" })}>
              {p.label}
            </Link>
          );
        })}
      </div>
      <form className="flex flex-wrap items-end gap-2 text-sm">
        <label className="grid gap-1">From<input type="date" name="from" defaultValue={f.from} className={input} /></label>
        <label className="grid gap-1">To<input type="date" name="to" defaultValue={f.to} className={input} /></label>
        <SelectField label="Staff" name="staff" defaultValue={f.staff ?? ""} className="min-w-48"
          options={[{ value: "", label: "Everyone" }, ...all.map((s) => ({ value: s.id, label: s.name }))]} />
        <Button type="submit" variant="outline">Show</Button>
      </form>

      {staff.length === 0 ? (
        <p className="rounded-xl bg-muted p-6 text-center text-sm text-muted-foreground">No staff activity in this period.</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Staff</TableHead><TableHead className="text-right">Services</TableHead><TableHead className="text-right">Service sales</TableHead>
              <TableHead className="text-right">Retail sales</TableHead><TableHead className="text-right">Commission</TableHead>
              <TableHead className="text-right">Tips</TableHead><TableHead className="text-right">Total pay</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {staff.map((s) => (
              <TableRow key={s.id}>
                <TableCell><Link href={`/app/commission?${new URLSearchParams({ from: f.from, to: f.to, staff: s.id })}`} className="font-medium hover:underline">{s.name}</Link></TableCell>
                <TableCell className="text-right tabular-nums">{s.services}</TableCell>
                <TableCell className="text-right tabular-nums">{money(s.service_sales)}</TableCell>
                <TableCell className="text-right tabular-nums">{money(s.retail_sales)}</TableCell>
                <TableCell className="text-right tabular-nums">{money(s.commission)}</TableCell>
                <TableCell className="text-right tabular-nums">{money(s.tips)}</TableCell>
                <TableCell className="text-right font-medium tabular-nums">{money(Number(s.commission) + Number(s.tips))}</TableCell>
              </TableRow>
            ))}
            {staff.length > 1 && (
              <TableRow className="font-medium">
                <TableCell>Total</TableCell>
                <TableCell className="text-right tabular-nums">{sum(staff, "services")}</TableCell>
                {["service_sales", "retail_sales", "commission", "tips"].map((k) => <TableCell key={k} className="text-right tabular-nums">{money(sum(staff, k))}</TableCell>)}
                <TableCell className="text-right tabular-nums">{money(sum(staff, "commission") + sum(staff, "tips"))}</TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      )}
      {allZeroCommission && (
        <p className="text-xs text-muted-foreground">
          Commission is 0? Set each stylist&apos;s commission rules under <Link href="/app/staff" className="underline">Staff → Commission</Link>.
        </p>
      )}

      {one && (
        <section className="grid gap-2">
          <h2 className="font-heading text-xl">{one.name}&apos;s lines</h2>
          {lines.length === 0 ? <p className="text-muted-foreground">Nothing sold in this period.</p> : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>When</TableHead><TableHead>Invoice</TableHead><TableHead>Item</TableHead>
                  <TableHead className="text-right">Sales</TableHead><TableHead className="text-right">Commission</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {lines.map((l, i) => (
                  <TableRow key={i}>
                    <TableCell className="text-muted-foreground">{formatDateTime(l.created_at, tenant.timezone)}</TableCell>
                    <TableCell><Link href={`/app/pos/sales/${l.sale_id}`} className="hover:underline">{l.number}</Link></TableCell>
                    <TableCell>{l.name}{l.quantity > 1 && ` × ${l.quantity}`}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(l.net)}</TableCell>
                    <TableCell className="text-right tabular-nums">{l.commission === null ? "-" : money(l.commission)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </section>
      )}

      {one && tipLines.length > 0 && (
        <section className="grid gap-2">
          <h2 className="font-heading text-xl">{one.name}&apos;s tips</h2>
          <Table>
            <TableHeader>
              <TableRow><TableHead>When</TableHead><TableHead>Invoice</TableHead><TableHead className="text-right">Tip</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {tipLines.map((t, i) => (
                <TableRow key={i}>
                  <TableCell className="text-muted-foreground">{formatDateTime(t.created_at, tenant.timezone)}</TableCell>
                  <TableCell><Link href={`/app/pos/sales/${t.sale_id}`} className="hover:underline">{t.number}</Link></TableCell>
                  <TableCell className="text-right tabular-nums">{money(t.amount)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </section>
      )}
    </Panel>
  );
}
