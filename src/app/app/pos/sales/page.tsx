import Link from "next/link";
import { Tag, PageHeader, Panel, Segmented } from "@/components/page-header";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requirePermission } from "@/lib/auth/server";
import { withUser } from "@/lib/db";
import { formatDateTime, formatPrice } from "@/lib/format";
import { SALE_STATUS, SALE_TONE } from "./data";

/** Sales, newest first; "Owed" lists part-paid sales (1.53). */
export default async function SalesPage({ searchParams }: PageProps<"/app/pos/sales">) {
  const { user, tenant, can } = await requirePermission("sales:view");
  const owed = (await searchParams).owed === "1";
  // ponytail: newest 300; date filters come with the sales report (1.71).
  const rows = await withUser(user.id, async (c) => (await c.query(
    `select * from (select s.id, s.number, s.created_at, s.status, s.total, sale_owed(s) owed, c.name customer
                      from sales s left join customers c on c.tenant_id = s.tenant_id and c.id = s.customer_id
                     where s.tenant_id = $1) x
      where not $2 or owed > 0 order by created_at desc limit 300`, [tenant.id, owed])).rows);

  return (
    <Panel className="grid gap-4">
      <PageHeader title="Sales">
        <Segmented label="Show" options={[
          { href: "/app/pos/sales", label: "All", active: !owed },
          { href: "/app/pos/sales?owed=1", label: "Owed", active: owed },
        ]} />
        {can("sales:create") && <Link href="/app/pos" className={buttonVariants()}>New sale</Link>}
      </PageHeader>
      {rows.length === 0 ? (
        <p className="rounded-2xl bg-muted p-6 text-center text-muted-foreground">
          {owed ? "Nobody owes anything." : "No sales yet. Check out a visit from its booking, or start a new sale."}
        </p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Invoice</TableHead><TableHead>When</TableHead><TableHead>Customer</TableHead><TableHead>Status</TableHead>
              <TableHead className="text-right">Total</TableHead><TableHead className="text-right">Owed</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((s) => (
              <TableRow key={s.id}>
                <TableCell><Link href={`/app/pos/sales/${s.id}`} className="font-medium hover:underline">{s.number}</Link></TableCell>
                <TableCell className="text-muted-foreground">{formatDateTime(s.created_at, tenant.timezone)}</TableCell>
                <TableCell>{s.customer ?? "Walk-in"}</TableCell>
                <TableCell><Tag tone={SALE_TONE[s.status]}>{SALE_STATUS[s.status]}</Tag></TableCell>
                <TableCell className="text-right tabular-nums">{formatPrice(s.total, tenant.currency)}</TableCell>
                <TableCell className="text-right tabular-nums">{Number(s.owed) > 0 ? formatPrice(s.owed, tenant.currency) : ""}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Panel>
  );
}
