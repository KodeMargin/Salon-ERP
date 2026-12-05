import { AccountPage } from "@/components/account";
import { requireAdmin } from "@/lib/auth/server";

export default async function Page() {
  await requireAdmin();
  return <AccountPage />;
}
