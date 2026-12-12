import { Plus } from "lucide-react";
import { cookies } from "next/headers";
import Link from "next/link";
import { Suspense } from "react";
import { AppShell } from "@/components/shell/app-shell";
import { ShellSkeleton } from "@/components/page-skeleton";
import { ADMIN_NAV } from "@/components/shell/nav";
import { UserMenu } from "@/components/shell/user-menu";
import { buttonVariants } from "@/components/ui/button";
import { getPlatformSettings } from "@/lib/admin";
import { localDate } from "@/lib/availability";
import { formatDate } from "@/lib/format";
import { requireAdmin } from "@/lib/auth/server";
import { signOut } from "@/app/login/actions";

async function Guard({ children }: { children: React.ReactNode }) {
  const [admin, jar, settings] = await Promise.all([requireAdmin(), cookies(), getPlatformSettings()]);
  return (
    <AppShell
      nav="admin"
      hrefs={ADMIN_NAV.map((i) => i.href)}
      brand={{ title: settings.platform_name || "Aura", subtitle: "Platform admin", href: "/admin" }}
      title={formatDate(localDate(new Date(), "UTC"))}
      search={{ action: "/admin/tenants", placeholder: "Search salons…" }}
      collapsed={jar.get("sidebar")?.value === "collapsed"}
      dark={jar.get("theme")?.value === "dark"}
      actions={<Link href="/admin/tenants/new" className={buttonVariants({ className: "h-9 px-3" })}><Plus /> <span className="max-sm:sr-only">New salon</span></Link>}
      userMenu={<UserMenu name={admin.name} email={admin.email} detail="Platform admin" signOut={signOut} items={[{ href: "/admin/account", label: "Account and security" }]} />}
    >
      {children}
    </AppShell>
  );
}

export default function AdminLayout({ children, modal }: LayoutProps<"/admin">) {
  return (
    <Suspense fallback={<ShellSkeleton />}>
      <Guard>{children}</Guard>
      {modal}
    </Suspense>
  );
}
