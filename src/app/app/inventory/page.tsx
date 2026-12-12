import Link from "next/link";
import { forbidden } from "next/navigation";
import { ActionForm, Field, SelectField } from "@/components/action-form";
import { FormDialog } from "@/components/form-dialog";
import { PageHeader, Panel, SPLIT, Segmented, Tag, StickyHead } from "@/components/page-header";
import { Button, buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireFeaturePermission } from "@/lib/auth/server";
import { formatPhone } from "@/lib/country";
import { withUser } from "@/lib/db";
import { formatPrice } from "@/lib/format";
import { addProduct, addSupplier, deleteSupplier, saveSupplier } from "./actions";
import { ProductFields, USAGE } from "./fields";

const LOW = `(p.reorder_level is not null and case when p.usage = 'retail' then p.retail_stock <= p.reorder_level when p.usage = 'professional' then p.pro_stock <= p.reorder_level else (p.retail_stock <= p.reorder_level or p.pro_stock <= p.reorder_level) end)`;

/** §8: products with stock on hand (1.60-1.62), the low-stock list (1.63) and suppliers (1.64). */
export default async function InventoryPage({ searchParams }: PageProps<"/app/inventory">) {
  const { user, tenant, hasFeature } = await requireFeaturePermission("inventory", "inventory:manage");
  const suppliersOn = hasFeature("suppliers");
  const sp = await searchParams;
  const show = sp.show === "low" || sp.show === "suppliers" ? sp.show : "products";
  if (show === "suppliers" && !suppliersOn) forbidden();
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  const escapedQ = q.replace(/[\\%_]/g, "\\$&");
  const usageFilter = typeof sp.usage === "string" && sp.usage in USAGE ? sp.usage : "";

  const { products, suppliers, taxRates } = await withUser(user.id, async (c) => {
    const [{ rows: products }, { rows: suppliers }, { rows: taxRates }] = await Promise.all([
      c.query(
        `select p.id, p.name, p.brand, p.sku, p.usage, p.retail_stock, p.pro_stock, p.price, p.cost, p.reorder_level, p.is_active,
                coalesce(${LOW}, false) low, s.name supplier
           from products p left join suppliers s on s.tenant_id = p.tenant_id and s.id = p.supplier_id
          where p.tenant_id = $1 and (not $2 or (p.is_active and ${LOW}))
            and ($3 = '' or p.name ilike '%' || $4 || '%' escape '\\' or p.brand ilike '%' || $4 || '%' escape '\\' or p.sku ilike $4 || '%' escape '\\' or p.barcode = $3)
            and ($5 = '' or p.usage = $5)
          order by not p.is_active, p.name`, [tenant.id, show === "low", q, escapedQ, usageFilter]),
      suppliersOn ? c.query(
        `select s.*, array(select name from products p where p.tenant_id = s.tenant_id and p.supplier_id = s.id order by name) products
           from suppliers s where s.tenant_id = $1 order by s.name`, [tenant.id]) : { rows: [] },
      c.query("select id, name || ' (' || rate::float8 || '%)' as name from tax_rates where tenant_id = $1 order by name", [tenant.id]),
    ]);
    return { products, suppliers, taxRates };
  });
  const money = (v: string | number) => formatPrice(v, tenant.currency);
  const stockValue = products.reduce((a, p) => {
    const qty = (p.usage === "professional" ? 0 : Math.max(Number(p.retail_stock), 0)) + (p.usage === "retail" ? 0 : Math.max(Number(p.pro_stock), 0));
    return a + qty * Number(p.cost ?? 0);
  }, 0);

  return (
    // Suppliers: the page fits the screen (the list and the form scroll on their own), so the content panel takes the
    // height left under the head.
    <div className={`grid gap-3 ${show === "suppliers" ? "lg:flex lg:h-[calc(100dvh-6rem)] lg:flex-col" : ""}`}>
      <StickyHead>
      <PageHeader title="Inventory" description={show !== "suppliers" && stockValue > 0 ? `${products.length} products · ${money(stockValue)} stock value at cost` : "Products for sale and for use in the salon, with what's on the shelf."}>
        <Segmented label="Show" options={[
          { href: "/app/inventory", label: "Products", active: show === "products" },
          { href: "/app/inventory?show=low", label: "Low stock", active: show === "low" },
          ...(suppliersOn ? [{ href: "/app/inventory?show=suppliers", label: "Suppliers", active: show === "suppliers" }] : []),
        ]} />
        {show !== "suppliers" && hasFeature("data_import") &&
          <Link href="/app/settings/import?kind=products" className={buttonVariants({ variant: "outline" })}>Import CSV</Link>}
        {show !== "suppliers" && (
          <FormDialog label="Add product" title="Add a product" description="Opening stock is what's on the shelf today.">
            <ActionForm action={addProduct} submit="Add product">
              <ProductFields suppliers={suppliers} taxRates={taxRates} showSupplier={suppliersOn} />
              <Field label="Retail stock now" name="openingRetail" inputMode="numeric" placeholder="0" />
              <Field label="Professional stock now" name="openingPro" inputMode="numeric" placeholder="0" />
            </ActionForm>
          </FormDialog>
        )}
      </PageHeader>
      {show !== "suppliers" && (
        <form className="flex flex-wrap items-end gap-2">
          {show === "low" && <input type="hidden" name="show" value="low" />}
          <input name="q" defaultValue={q} placeholder="Search by name, brand, SKU or barcode" aria-label="Search products"
            className="h-9 w-full max-w-sm rounded-lg border border-input bg-card shadow-[0_1px_2px_rgb(60_20_30/0.04)] px-3 text-sm" />
          <div className="w-40">
            <SelectField label="Use" hideLabel name="usage" defaultValue={usageFilter}
              options={[{ value: "", label: "All uses" }, ...Object.entries(USAGE).map(([value, label]) => ({ value, label }))]} />
          </div>
          <Button type="submit" variant="outline">Search</Button>
          {(q || usageFilter) && <Link href={show === "low" ? "/app/inventory?show=low" : "/app/inventory"} className="self-center text-xs text-muted-foreground underline">Clear</Link>}
        </form>
      )}
      </StickyHead>
      <Panel className={`grid gap-4 ${show === "suppliers" ? "lg:flex lg:min-h-0 lg:flex-1 lg:flex-col" : ""}`}>
      {show !== "suppliers" ? (
        <>
          {products.length === 0 ? (
            <p className="rounded-2xl bg-muted p-6 text-center text-muted-foreground">
              {show === "low" ? "Nothing is low. Set a reorder level on a product to have it listed here." : q ? "No products match." : "No products yet."}
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Product</TableHead><TableHead>Use</TableHead>
                  <TableHead className="text-right">Retail stock</TableHead><TableHead className="text-right">Professional stock</TableHead>
                  {show === "low" && suppliersOn ? <TableHead>Supplier</TableHead> : <TableHead className="text-right">Price</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {products.map((p) => (
                  <TableRow key={p.id} className={p.is_active ? "" : "text-muted-foreground"}>
                    <TableCell>
                      <Link href={`/app/inventory/${p.id}`} className="font-medium hover:underline">{p.name}</Link>
                      <span className="block text-xs text-muted-foreground">{[p.brand, p.sku, !p.is_active && "inactive"].filter(Boolean).join(" · ")}</span>
                    </TableCell>
                    <TableCell>{USAGE[p.usage]}</TableCell>
                    <TableCell className={`text-right tabular-nums ${p.retail_stock < 0 ? "text-destructive" : ""}`}>{p.usage === "professional" ? "" : p.retail_stock}</TableCell>
                    <TableCell className={`text-right tabular-nums ${p.pro_stock < 0 ? "text-destructive" : ""}`}>{p.usage === "retail" ? "" : p.pro_stock}</TableCell>
                    {show === "low" && suppliersOn ? <TableCell>{p.supplier ?? "-"}</TableCell> : (
                      <TableCell className="text-right tabular-nums">
                        {p.low && <Tag tone="tone-red" className="mr-2">Low</Tag>}{p.usage === "professional" ? "" : money(p.price)}
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </>
      ) : (
        <div className={`grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] ${SPLIT}`}>
          <ul className="grid gap-3">
            {suppliers.length === 0 && <p className="text-muted-foreground">No suppliers yet.</p>}
            {suppliers.map((s) => (
              <li key={s.id} className="grid gap-1 rounded-xl bg-muted/50 p-3 text-sm">
                <span className="flex items-center gap-2">
                  <span className="font-medium">{s.name}</span>
                  <span className="ml-auto flex">
                    <FormDialog label="Edit" title={`Edit ${s.name}`} variant="ghost" size="sm">
                      <ActionForm action={saveSupplier.bind(null, s.id)} submit="Save">
                        <SupplierFields s={s} />
                      </ActionForm>
                    </FormDialog>
                    <FormDialog label="Remove" title={`Remove ${s.name}?`} variant="ghost" size="sm"
                      description="Products linked to this supplier will keep their stock history, with no supplier assigned.">
                      <form action={deleteSupplier.bind(null, s.id)}><Button type="submit" variant="destructive">Remove supplier</Button></form>
                    </FormDialog>
                  </span>
                </span>
                <span className="text-muted-foreground">{[s.contact, s.email, s.phone && formatPhone(s.phone)].filter(Boolean).join(" · ")}</span>
                {s.notes && <span className="whitespace-pre-line">{s.notes}</span>}
                <span className="text-muted-foreground">{s.products.length ? `Supplies ${s.products.join(", ")}` : "No products linked yet."}</span>
              </li>
            ))}
          </ul>
          <section className="grid gap-2 rounded-xl bg-muted/50 p-4">
            <h2 className="font-heading text-xl">Add a supplier</h2>
            <ActionForm key={suppliers.length} action={addSupplier} submit="Add supplier">
              <SupplierFields />
            </ActionForm>
          </section>
        </div>
      )}
      </Panel>
    </div>
  );
}

type Supplier = { name: string; contact: string | null; email: string | null; phone: string | null; notes: string | null };

function SupplierFields({ s }: { s?: Supplier }) {
  return (
    <>
      <Field label="Name" name="name" defaultValue={s?.name} required maxLength={100} />
      <Field label="Contact person" name="contact" defaultValue={s?.contact ?? ""} maxLength={100} />
      <Field label="Email" name="email" type="email" defaultValue={s?.email ?? ""} />
      <Field label="Phone (with country code)" name="phone" type="tel" defaultValue={s?.phone ? formatPhone(s.phone) : ""} />
      <Field label="Notes (account number, delivery days…)" name="notes" defaultValue={s?.notes ?? ""} maxLength={1000} />
    </>
  );
}
