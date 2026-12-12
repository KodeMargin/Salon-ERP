import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ActionForm, Field, SelectField } from "@/components/action-form";
import { PageHeader, Panel, SPLIT } from "@/components/page-header";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireFeaturePermission } from "@/lib/auth/server";
import { withUser } from "@/lib/db";
import { formatDateTime } from "@/lib/format";
import { deleteProduct, recordStock, saveProduct, transferStock } from "../actions";
import { ProductFields, USAGE } from "../fields";

/** Must match stock_movements_kind_check (011_staff_inventory.sql). */
const KIND: Record<string, string> = { in: "Stock in", sale: "Sold", refund: "Refunded", adjust: "Adjusted" };
const POOL: Record<string, string> = { retail: "Retail", pro: "Professional" };
// Which stock each kind of product keeps (1.62).
const POOLS: Record<string, ("retail" | "pro")[]> = { retail: ["retail"], professional: ["pro"], both: ["retail", "pro"] };

/** One product: its details, stock on hand by kind (1.62), and its stock ledger (1.61). */
export default async function ProductPage({ params }: PageProps<"/app/inventory/[id]">) {
  const { user, tenant, hasFeature } = await requireFeaturePermission("inventory", "inventory:manage");
  const suppliersOn = hasFeature("suppliers");
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const data = await withUser(user.id, async (c) => {
    const [{ rows: [p] }, { rows: moves }, { rows: suppliers }, { rows: taxRates }] = await Promise.all([
      c.query("select * from products where tenant_id = $1 and id = $2", [tenant.id, id]),
      c.query(
        `select m.created_at, m.stock, m.kind, m.quantity, m.note, m.sale_id, s.number, u.name who
           from stock_movements m left join sales s on s.tenant_id = m.tenant_id and s.id = m.sale_id
           left join member_profiles($1) u on u.user_id = m.created_by
          where m.tenant_id = $1 and m.product_id = $2 order by m.created_at desc limit 200`, [tenant.id, id]),
      suppliersOn ? c.query("select id, name from suppliers where tenant_id = $1 order by name", [tenant.id]) : { rows: [] },
      c.query("select id, name || ' (' || rate::float8 || '%)' as name from tax_rates where tenant_id = $1 order by name", [tenant.id]),
    ]);
    return { p, moves, suppliers, taxRates };
  });
  const { p, moves } = data;
  if (!p) notFound();
  const pools = POOLS[p.usage];

  return (
    <Panel fill className="grid gap-6">
      <PageHeader title={p.name} back={{ href: "/app/inventory", label: "Inventory" }} description={
        <span className="flex flex-wrap gap-x-4">
          {USAGE[p.usage]}
          {pools.map((k) => <span key={k}>{POOL[k]} stock <span className={`font-medium tabular-nums ${p[`${k}_stock`] < 0 ? "text-destructive" : "text-foreground"}`}>{p[`${k}_stock`]}</span></span>)}
          {p.reorder_level !== null && <span>Reorder at {p.reorder_level}</span>}
        </span>
      } />

      <div className={`grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_22rem] ${SPLIT}`}>
        <ActionForm action={saveProduct.bind(null, p.id)} submit="Save product">
          <ProductFields p={p} suppliers={data.suppliers} taxRates={data.taxRates} showSupplier={suppliersOn} />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="isActive" defaultChecked={p.is_active} className="size-4 accent-primary" />
            Active (sold at the till, listed for stock)
          </label>
        </ActionForm>

        <div className="grid gap-8">
          <section className="grid gap-2">
            <h2 className="font-heading text-xl">Record stock</h2>
            <ActionForm key={moves.length} action={recordStock.bind(null, p.id)} submit="Record">
              <SelectField label="What happened" name="kind" options={[
                { value: "in", label: "Stock in (a delivery)" },
                { value: "adjust", label: "Adjustment (a count, damage, used on a client)" },
              ]} />
              {pools.length > 1
                ? <SelectField label="Which stock" name="stock" options={pools.map((k) => ({ value: k, label: POOL[k] }))} />
                : <input type="hidden" name="stock" value={pools[0]} />}
              <Field label="Items (negative to take away)" name="quantity" inputMode="numeric" placeholder="6 or -2" required />
              <Field label="Note (needed for adjustments)" name="note" maxLength={200} />
            </ActionForm>
          </section>
          {p.usage === "both" && (
            <section className="grid gap-2">
              <h2 className="font-heading text-xl">Transfer stock</h2>
              <ActionForm key={`tr-${moves.length}`} action={transferStock.bind(null, p.id)} submit="Transfer" variant="outline">
                <SelectField label="Direction" name="from" options={[
                  { value: "retail", label: "Retail → Professional (back-bar)" },
                  { value: "pro", label: "Professional → Retail" },
                ]} />
                <Field label="Items" name="quantity" inputMode="numeric" placeholder="e.g. 2" required />
                <Field label="Note (optional)" name="note" maxLength={200} />
              </ActionForm>
            </section>
          )}
          <section className="grid gap-2">
            <h2 className="font-heading text-xl">Delete</h2>
            <ActionForm action={deleteProduct.bind(null, p.id)} submit="Delete product" variant="outline">
              <p className="text-sm text-muted-foreground">Only a product with no stock history can be deleted. Untick “Active” to hide it.</p>
            </ActionForm>
          </section>
        </div>
      </div>

      <section className="grid gap-2">
        <h2 className="font-heading text-xl">Stock history</h2>
        {moves.length === 0 ? <p className="text-muted-foreground">No stock recorded yet.</p> : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>When</TableHead><TableHead>What</TableHead><TableHead>Stock</TableHead>
                <TableHead className="text-right">Items</TableHead><TableHead>Note</TableHead><TableHead>By</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {moves.map((m, i) => (
                <TableRow key={i}>
                  <TableCell className="text-muted-foreground">{formatDateTime(m.created_at, tenant.timezone)}</TableCell>
                  <TableCell>
                    {KIND[m.kind]}
                    {m.number && <> · <Link href={`/app/pos/sales/${m.sale_id}`} className="hover:underline">invoice {m.number}</Link></>}
                  </TableCell>
                  <TableCell>{POOL[m.stock]}</TableCell>
                  <TableCell className="text-right tabular-nums">{m.quantity > 0 ? `+${m.quantity}` : m.quantity}</TableCell>
                  <TableCell>{m.note}</TableCell>
                  <TableCell className="text-muted-foreground">{m.who}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>
    </Panel>
  );
}
