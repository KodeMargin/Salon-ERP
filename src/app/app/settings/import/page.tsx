import { notFound } from "next/navigation";
import { PageHeader, Panel } from "@/components/page-header";
import { getTenantContext } from "@/lib/auth/server";
import type { ImportKind } from "./fields";
import { importKinds, ImportTabs } from "./import-tabs";

/** Where each kind lives, for the back link when opened from that list (?kind=). */
const FROM: Record<ImportKind, { href: string; label: string }> = {
  clients: { href: "/app/customers", label: "Customers" },
  services: { href: "/app/services", label: "Services" },
  products: { href: "/app/inventory", label: "Inventory" },
  staff: { href: "/app/staff", label: "Staff" },
};

export default async function ImportPage({ searchParams }: PageProps<"/app/settings/import">) {
  const { tenant, can } = await getTenantContext();
  const kinds = importKinds(tenant.flags, can);
  if (!kinds.length) notFound();
  const { kind } = await searchParams;
  const from = kinds.find((k) => k === kind);
  return (
    <Panel className="grid gap-6">
      <PageHeader title="Import" back={from ? FROM[from] : { href: "/app/settings", label: "Settings" }}
        description="Bring clients, services, products or staff over from a spreadsheet or another booking system's export." />
      <ImportTabs kinds={kinds} initial={from} />
    </Panel>
  );
}
