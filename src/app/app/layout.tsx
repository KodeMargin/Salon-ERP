import { Plus } from "lucide-react";
import { cookies } from "next/headers";
import Link from "next/link";
import { Suspense } from "react";
import { AppShell } from "@/components/shell/app-shell";
import { APP_NAV, visibleHrefs } from "@/components/shell/nav";
import { UserMenu } from "@/components/shell/user-menu";
import { Button, buttonVariants } from "@/components/ui/button";
import { localDate } from "@/lib/availability";
import { formatDate } from "@/lib/format";
import { getTenantContext, impersonatedBy } from "@/lib/auth/server";
import { signOut } from "@/app/login/actions";
import { stopImpersonating } from "@/app/admin/actions";

// The session read sits inside the boundary, per the Cache Components auth guide.
async function Shell({ children }: { children: React.ReactNode }) {
  const [{ tenant, user, role, can }, admin, jar] = await Promise.all([getTenantContext(), impersonatedBy(), cookies()]);
  const bookingPage = can("bookings:view") ? { href: `/${tenant.slug}`, label: "Booking page" } : undefined;
  const offline = tenant.subscriptionStatus === "paused" || tenant.subscriptionStatus === "cancelled";

  return (
    <AppShell
      nav="app"
      hrefs={visibleHrefs(APP_NAV, can)}
      brand={{ title: tenant.name, subtitle: `/${tenant.slug}`, href: "/app", logo: tenant.logoUrl }}
      title={formatDate(localDate(new Date(), tenant.timezone))}
      search={can("customers:view") ? { action: "/app/customers", placeholder: "Search customers…" } : undefined}
      external={bookingPage}
      collapsed={jar.get("sidebar")?.value === "collapsed"}
      dark={jar.get("theme")?.value === "dark"}
      actions={can("bookings:create") && (
        <Link href="/app/bookings/new" className={buttonVariants({ className: "h-9 px-3" })}><Plus /> <span className="max-sm:sr-only">New booking</span></Link>
      )}
      userMenu={<UserMenu name={user.name} email={user.email} detail={`${role.name} · ${tenant.name}`} link={bookingPage} signOut={signOut} />}
      banners={<>
        {admin && (
          <div className="flex flex-wrap items-center justify-center gap-3 rounded-xl bg-red-50 px-4 py-2 text-sm text-red-900">
            Logged in as {user.email} (support).
            <form action={stopImpersonating}><Button type="submit" size="xs" variant="outline">Stop impersonating</Button></form>
          </div>
        )}
        {offline && (
          <div role="status" className="rounded-xl bg-amber-100 px-4 py-2 text-center text-sm text-amber-950">
            This salon&apos;s subscription is {tenant.subscriptionStatus}. The booking page is offline for customers.
          </div>
        )}
      </>}
    >
      {children}
    </AppShell>
  );
}

export default function AppLayout({ children, modal }: LayoutProps<"/app">) {
  return (
    <Suspense fallback={<p className="p-4 text-sm text-muted-foreground">Loading…</p>}>
      <Shell>{children}</Shell>
      {modal}
    </Suspense>
  );
}
