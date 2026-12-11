import { Field, SelectField } from "@/components/action-form";

/** Must match products_usage_check (011_staff_inventory.sql). */
export const USAGE: Record<string, string> = { retail: "Retail", professional: "Professional use", both: "Retail and professional" };
const usageOptions = Object.entries(USAGE).map(([value, label]) => ({ value, label }));

type Option = { id: string; name: string };
type Product = {
  name: string; brand: string | null; sku: string | null; barcode: string | null; supplier_id: string | null; tax_rate_id: string | null;
  cost: string | null; price: string; usage: string; reorder_level: number | null;
};

/** The product form's fields (1.60, 1.62, 1.63), read by productSchema in ./actions.ts. */
export function ProductFields({ p, suppliers, taxRates, showSupplier = true }: {
  p?: Product; suppliers: Option[]; taxRates: Option[]; showSupplier?: boolean;
}) {
  return (
    <>
      <Field label="Name" name="name" defaultValue={p?.name} required maxLength={100} />
      <Field label="Brand" name="brand" defaultValue={p?.brand ?? ""} maxLength={100} />
      <Field label="SKU" name="sku" defaultValue={p?.sku ?? ""} maxLength={50} />
      <Field label="Barcode" name="barcode" defaultValue={p?.barcode ?? ""} maxLength={50} />
      <SelectField label="Use" name="usage" defaultValue={p?.usage} options={usageOptions} />
      {showSupplier && (
        <SelectField label="Supplier" name="supplierId" defaultValue={p?.supplier_id ?? ""}
          options={[{ value: "", label: "No supplier" }, ...suppliers.map((s) => ({ value: s.id, label: s.name }))]} />
      )}
      <Field label="Cost price" name="cost" inputMode="decimal" defaultValue={p?.cost ?? ""} placeholder="0.00" />
      <Field label="Retail price" name="price" inputMode="decimal" defaultValue={p?.price ?? ""} placeholder="0.00" />
      <SelectField label="Tax rate" name="taxRateId" defaultValue={p?.tax_rate_id ?? ""}
        options={[{ value: "", label: "No tax" }, ...taxRates.map((r) => ({ value: r.id, label: r.name }))]} />
      <Field label="Reorder at (items, blank = no alert)" name="reorderLevel" inputMode="numeric" defaultValue={p?.reorder_level ?? ""} />
    </>
  );
}
