import { Plus } from "lucide-react";
import { cookies } from "next/headers";
import Link from "next/link";
import { Suspense } from "react";
import { AppShell } from "@/components/shell/app-shell";
import { ShellSkeleton } from "@/components/page-skeleton";
import { Bell } from "@/components/shell/bell";
import { IdleLogout } from "@/components/shell/idle-logout";
import { APP_NAV, visibleHrefs } from "@/components/shell/nav";
import { UserMenu } from "@/components/shell/user-menu";
import { Button, buttonVariants } from "@/components/ui/button";
import { helpItems } from "@/lib/admin";
import { localDate } from "@/lib/availability";
import { withUser } from "@/lib/db";
import { formatDate, formatDateTime } from "@/lib/format";
import { getTenantContext, impersonatedBy } from "@/lib/auth/server";
import { signOut } from "@/app/login/actions";
import { stopImpersonating } from "@/app/admin/actions";
import { markAllRead, openNotification } from "./notifications/actions";
import { StylistSetup } from "./me/my-services";
import { Onboarding } from "./onboarding";
import { switchBack } from "./switch/actions";

// The session read sits inside the boundary, per the Cache Components auth guide.
async function Shell({ children, modal }: { children: React.ReactNode; modal: React.ReactNode }) {
  const [{ tenant, user, role, can, hasFeature, device, staffId }, admin, jar, help] = await Promise.all([getTenantContext(), impersonatedBy(), cookies(), helpItems()]);
  const notices = await withUser(user.id, async (c) => (await c.query(
    `select id, title, created_at, read_at is not null read, count(*) filter (where read_at is null) over () unread
       from notifications order by created_at desc limit 15`)).rows);
  const bookingPage = can("bookings:view") && hasFeature("online_booking") ? { href: `/${tenant.slug}`, label: "Booking page" } : undefined;
  const offline = tenant.subscriptionStatus === "paused" || tenant.subscriptionStatus === "cancelled";
  // The owner completes the salon's details and hours first; support (impersonating) goes straight in.
  // Someone with a staff profile picks the services they do, once (StylistSetup).
  const setup = admin ? null
    : role.isOwner ? (device ? null : await Onboarding({ userId: user.id, tenantId: tenant.id }))
    : staffId ? await StylistSetup({ userId: user.id, tenantId: tenant.id, staffId }) : null;

  return (
    <AppShell
      nav="app"
      hrefs={visibleHrefs(APP_NAV, can, hasFeature)}
      brand={{ title: tenant.name, subtitle: `/${tenant.slug}`, href: "/app", logo: tenant.logoUrl }}
      title={formatDate(localDate(new Date(), tenant.timezone))}
      search={can("customers:view") && hasFeature("customers") ? { action: "/app/customers", placeholder: "Search customers…" } : undefined}
      external={bookingPage}
      collapsed={jar.get("sidebar")?.value === "collapsed"}
      dark={jar.get("theme")?.value === "dark"}
      actions={<>
        {can("bookings:create") && hasFeature("bookings") && (
          <Link href="/app/bookings/new" className={buttonVariants({ className: "h-9 px-3" })}><Plus /> <span className="max-sm:sr-only">New booking</span></Link>
        )}
        <Bell items={notices.map((n) => ({ id: n.id, title: n.title, read: n.read, created_at: formatDateTime(n.created_at, tenant.timezone) }))}
          unread={Number(notices[0]?.unread ?? 0)} open={openNotification} markAll={markAllRead} />
        {tenant.idleLogoutMin && !admin && <IdleLogout minutes={tenant.idleLogoutMin} signOut={signOut} />}
      </>}
      userMenu={<UserMenu name={user.name} email={user.email} photo={user.photo} detail={`${role.name} · ${tenant.name}`} link={bookingPage} signOut={signOut}
        items={[
          { href: "/app/profile", label: "Profile" },
          ...(device ? [] : [{ href: "/app/account", label: "Account and security" }]),
          ...(tenant.pinSwitching ? [{ href: "/app/switch", label: "Switch user (PIN)" }] : []),
          ...help,
        ]} />}
      banners={<>
        {device && (
          <div className="flex flex-wrap items-center justify-center gap-3 rounded-xl bg-sky-50 px-4 py-2 text-sm text-sky-950">
            {user.name || user.email} is working on {device.name || device.email}&apos;s login.
            <form action={switchBack}><Button type="submit" size="xs" variant="outline">Switch back</Button></form>
          </div>
        )}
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
      {setup ?? <>{children}{modal}</>}
    </AppShell>
  );
}

export default function AppLayout({ children, modal }: LayoutProps<"/app">) {
  return (
    <Suspense fallback={<ShellSkeleton />}>
      <Shell modal={modal}>{children}</Shell>
    </Suspense>
  );
}
