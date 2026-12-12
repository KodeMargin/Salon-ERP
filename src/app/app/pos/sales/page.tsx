import { Printer } from "lucide-react";
import Link from "next/link";
import { z } from "zod";
import { SelectField } from "@/components/action-form";
import { Tag, PageHeader, Panel, Segmented } from "@/components/page-header";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireFeaturePermission } from "@/lib/auth/server";
import { formatPhone } from "@/lib/country";
import { withUser } from "@/lib/db";
import { PAYMENT_METHOD } from "@/lib/email";
import { formatDateTime, formatPrice } from "@/lib/format";
import { SALE_STATUS, SALE_TONE } from "./data";

const dateInput = "h-9 rounded-lg border border-input bg-card shadow-[0_1px_2px_rgb(60_20_30/0.04)] px-2 text-sm";

/**
 * Sales, newest first; "Owed" lists part-paid sales (1.53). Each row opens the sale, where its bill can be printed or
 * emailed again. q: an invoice number, or part of the customer's name or phone.
 */
export default async function SalesPage({ searchParams }: PageProps<"/app/pos/sales">) {
  const { user, tenant, can } = await requireFeaturePermission("pos", "sales:view");
  const sp = await searchParams;
  const owed = sp.owed === "1";
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  const from = z.iso.date().safeParse(sp.from).data ?? null;
  const to = z.iso.date().safeParse(sp.to).data ?? null;
  const status = typeof sp.status === "string" && sp.status in SALE_STATUS ? sp.status : null;
  const digits = q.replace(/[^\d]/g, "").replace(/^0+/, ""); // phones are E.164: "077 123" finds "+9477123…"
  const rows = await withUser(user.id, async (c) => (await c.query(
    `select * from (
       select s.id, s.number, s.created_at, s.status, s.total, sale_owed(s) owed, c.name customer, c.phone,
              (select string_agg(l.name || case when l.quantity > 1 then ' × ' || l.quantity else '' end, ', ' order by l.position)
                 from sale_lines l where l.tenant_id = s.tenant_id and l.sale_id = s.id) items,
              (select array_agg(distinct p.method) from payments p where p.tenant_id = s.tenant_id and p.sale_id = s.id and p.amount > 0) methods
         from sales s left join customers c on c.tenant_id = s.tenant_id and c.id = s.customer_id
        where s.tenant_id = $1
          and ($3 = '' or s.number::text = $3 or c.name ilike $4 or ($5 <> '' and c.phone like '%' || $5 || '%'))
          and ($6::date is null or s.created_at >= $6::date::timestamp at time zone $9)
          and ($7::date is null or s.created_at < ($7::date + 1)::timestamp at time zone $9)
          and ($8::text is null or s.status = $8)) x
      where not $2 or owed > 0 order by created_at desc limit 300`,
    [tenant.id, owed, q, `%${q.replace(/[\\%_]/g, "\\$&")}%`, digits, from, to, status, tenant.timezone])).rows);
  const tab = (o: boolean) => `/app/pos/sales?${new URLSearchParams({ ...(o && { owed: "1" }), ...(q && { q }), ...(from && { from }), ...(to && { to }), ...(status && { status }) })}`;
  const totalAmount = rows.filter((r) => r.status !== "void").reduce((a, r) => a + Number(r.total), 0);

  return (
    <Panel className="grid gap-4">
      <PageHeader title="Sales" description={rows.length ? `${rows.length} sales · ${formatPrice(totalAmount, tenant.currency)} total (excluding voids)` : "Open a sale to see its bill, print it again or email it."}>
        <Segmented label="Show" options={[
          { href: tab(false), label: "All", active: !owed },
          { href: tab(true), label: "Owed", active: owed },
        ]} />
        {can("sales:create") && <Link href="/app/pos" className={buttonVariants()}>New sale</Link>}
      </PageHeader>
      <form className="flex flex-wrap items-end gap-2 text-sm">
        {owed && <input type="hidden" name="owed" value="1" />}
        <label className="grid min-w-52 flex-1 gap-1">Search<Input name="q" type="search" defaultValue={q} placeholder="Invoice #, customer name or phone" aria-label="Search sales" /></label>
        <label className="grid gap-1">From<input type="date" name="from" defaultValue={from ?? ""} className={dateInput} /></label>
        <label className="grid gap-1">To<input type="date" name="to" defaultValue={to ?? ""} className={dateInput} /></label>
        <div className="w-36"><SelectField label="Status" name="status" defaultValue={status ?? ""} options={[{ value: "", label: "Any status" }, ...Object.entries(SALE_STATUS).map(([value, label]) => ({ value, label }))]} /></div>
        <Button type="submit" variant="outline">Filter</Button>
        {(q || from || to || status) && <Link href={owed ? "/app/pos/sales?owed=1" : "/app/pos/sales"} className="self-center text-xs text-muted-foreground underline">Clear</Link>}
      </form>
      {rows.length === 0 ? (
        <p className="rounded-2xl bg-muted p-6 text-center text-muted-foreground">
          {q ? `No sales match “${q}”.` : owed ? "Nobody owes anything." : "No sales yet. Check out a visit from its booking, or start a new sale."}
        </p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Invoice</TableHead><TableHead>When</TableHead><TableHead>Customer</TableHead><TableHead>Items</TableHead>
              <TableHead>Paid by</TableHead><TableHead>Status</TableHead>
              <TableHead className="text-right">Total</TableHead><TableHead className="text-right">Owed</TableHead><TableHead><span className="sr-only">Bill</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((s) => (
              // The invoice link covers the whole row (after:inset-0), so anywhere on it opens the sale.
              <TableRow key={s.id} className="relative cursor-pointer hover:bg-muted/50">
                <TableCell>
                  <Link href={`/app/pos/sales/${s.id}`} className="font-medium after:absolute after:inset-0 hover:underline">{s.number}</Link>
                </TableCell>
                <TableCell className="whitespace-nowrap text-muted-foreground">{formatDateTime(s.created_at, tenant.timezone)}</TableCell>
                <TableCell>
                  <span className="block">{s.customer ?? "Walk-in"}</span>
                  {s.phone && <span className="block text-xs whitespace-nowrap text-muted-foreground">{formatPhone(s.phone)}</span>}
                </TableCell>
                <TableCell className="max-w-64 truncate text-muted-foreground" title={s.items ?? ""}>{s.items}</TableCell>
                <TableCell className="text-muted-foreground">{(s.methods ?? []).map((m: string) => PAYMENT_METHOD[m] ?? m).join(", ")}</TableCell>
                <TableCell><Tag tone={SALE_TONE[s.status]}>{SALE_STATUS[s.status]}</Tag></TableCell>
                <TableCell className="text-right tabular-nums">{formatPrice(s.total, tenant.currency)}</TableCell>
                <TableCell className="text-right tabular-nums">{Number(s.owed) > 0 ? formatPrice(s.owed, tenant.currency) : ""}</TableCell>
                <TableCell className="text-right">
                  {/* relative z-10: above the row's link, so this one opens the bill and prints it. */}
                  <Link href={`/app/pos/sales/${s.id}?print=1`} className={buttonVariants({ variant: "outline", size: "sm", className: "relative z-10" })}
                    aria-label={`Print invoice ${s.number}`}>
                    <Printer /> Print
                  </Link>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Panel>
  );
}
