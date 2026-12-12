import Link from "next/link";
import { AccountPage } from "@/components/account";
import { PageHeader, Panel } from "@/components/page-header";
import { buttonVariants } from "@/components/ui/button";
import { getTenantContext } from "@/lib/auth/server";

export default async function Page() {
  const { tenant, user, device } = await getTenantContext();
  if (device) {
    return (
      <Panel className="grid max-w-xl gap-4">
        <PageHeader title="Account and security" description="Account settings are unavailable while working on a shared device login." />
        <p className="text-sm text-muted-foreground">
          You are currently PIN-switched on {device.name || device.email}&apos;s login. Switch back to your own login to manage passwords, two-factor authentication, sessions, or your PIN.
        </p>
        <div>
          <Link href="/app/switch" className={buttonVariants({ variant: "outline" })}>Switch user (PIN)</Link>
        </div>
      </Panel>
    );
  }
  return <AccountPage pin={tenant.pinSwitching ? { tenantId: tenant.id, userId: user.id } : undefined} />;
}
