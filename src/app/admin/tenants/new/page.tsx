import { PageHeader, Panel } from "@/components/page-header";
import { requireAdmin } from "@/lib/auth/server";
import { NEW_SALON_HELP, NewSalonForm } from "./form";

/** Full-page version, for a refresh or a shared link; in-app links open the modal (@modal/(.)tenants/new). */
export default async function NewTenantPage() {
  await requireAdmin();
  return (
    <Panel className="mx-auto grid w-full max-w-lg gap-6">
      <PageHeader title="New salon" back={{ href: "/admin/tenants", label: "Salons" }} description={NEW_SALON_HELP} />
      <NewSalonForm />
    </Panel>
  );
}
