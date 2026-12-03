import { RouteModal } from "@/components/route-modal";
import { requireAdmin } from "@/lib/auth/server";
import { NEW_SALON_HELP, NewSalonForm } from "../../../tenants/new/form";

/** /admin/tenants/new opened from inside the console: same form, in a modal over the current page. */
export default async function NewSalonModal() {
  await requireAdmin();
  return (
    <RouteModal title="New salon" description={NEW_SALON_HELP}>
      <NewSalonForm />
    </RouteModal>
  );
}
