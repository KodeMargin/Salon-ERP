import { Suspense } from "react";
import { RouteModal } from "@/components/route-modal";
import { requireAdmin } from "@/lib/auth/server";
import { NEW_SALON_HELP, NewSalonForm } from "../../../tenants/new/form";

/** /admin/tenants/new opened from inside the console: same form, in a modal over the current page. The admin check runs inside the boundary. */
export default function NewSalonModal() {
  return (
    <RouteModal title="New salon" description={NEW_SALON_HELP}>
      <Suspense fallback={<div aria-busy="true" aria-label="Loading" className="h-40 animate-pulse rounded-xl bg-muted" />}>
        <Form />
      </Suspense>
    </RouteModal>
  );
}

async function Form() {
  await requireAdmin();
  return <NewSalonForm />;
}
