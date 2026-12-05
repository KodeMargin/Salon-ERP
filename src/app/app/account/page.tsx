import { AccountPage } from "@/components/account";
import { getTenantContext } from "@/lib/auth/server";

export default async function Page() {
  const { tenant, user, device } = await getTenantContext();
  // The PIN belongs to the login itself, so it's only offered on your own login.
  return <AccountPage pin={tenant.pinSwitching && !device ? { tenantId: tenant.id, userId: user.id } : undefined} />;
}
