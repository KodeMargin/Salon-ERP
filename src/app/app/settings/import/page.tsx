import { notFound } from "next/navigation";
import { PageHeader, Panel } from "@/components/page-header";
import { getTenantContext } from "@/lib/auth/server";
import type { ImportKind } from "./fields";
import { Importer } from "./importer";

export default async function ImportPage() {
  const { tenant, can } = await getTenantContext();
  const kinds = ([
    ["clients", can("customers:update") && can("bookings:create")],
    ["services", can("services:manage") && can("prices:update")],
    ["products", can("inventory:manage")],
  ] as const).filter(([, ok]) => ok).map(([k]) => k as ImportKind);
  if (!tenant.flags.includes("data_import") || !kinds.length) notFound();
  return (
    <Panel className="grid gap-6">
      <PageHeader title="Import" back={{ href: "/app/settings", label: "Settings" }}
        description="Bring clients, services or products over from a spreadsheet or another booking system's export." />
      <Importer kinds={kinds} />
    </Panel>
  );
}
