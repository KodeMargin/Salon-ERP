import Link from "next/link";
import { Suspense } from "react";
import { Button } from "@/components/ui/button";
import { getTenantContext, impersonatedBy } from "@/lib/auth/server";
import { signOut } from "@/app/login/actions";
import { stopImpersonating } from "@/app/admin/actions";

const nav = "text-sm underline-offset-4 hover:underline";

// The session read sits inside the boundary, per the Cache Components auth guide.
async function Shell({ children }: { children: React.ReactNode }) {
  const [{ tenant, user, role, can }, admin] = await Promise.all([getTenantContext(), impersonatedBy()]);
  return (
    <>
      {admin && (
        <div className="flex items-center justify-center gap-3 bg-destructive/10 px-4 py-1 text-sm">
          Logged in as {user.email} (support).
          <form action={stopImpersonating}><Button type="submit" size="xs" variant="outline">Stop impersonating</Button></form>
        </div>
      )}
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-4 py-3">
        <Link href="/app" className="font-heading text-2xl font-semibold">{tenant.name}</Link>
        {(can("bookings:view") || can("my-bookings:view")) && (
          <>
            <Link href="/app/calendar" className={nav}>Calendar</Link>
            <Link href="/app/bookings" className={nav}>Bookings</Link>
          </>
        )}
        {can("customers:view") && <Link href="/app/customers" className={nav}>Customers</Link>}
        {can("services:view") && <Link href="/app/services" className={nav}>Services</Link>}
        {can("staff:view") && <Link href="/app/staff" className={nav}>Staff</Link>}
        {(can("members:view") || can("roles:view")) && <Link href="/app/team" className={nav}>Team</Link>}
        {can("settings:view") && <Link href="/app/settings" className={nav}>Settings</Link>}
        <span className="ml-auto text-sm text-muted-foreground">{user.name} · {role.name}</span>
        <form action={signOut}><Button type="submit" variant="ghost" size="sm">Sign out</Button></form>
      </header>
      <main className="flex-1 p-4">{children}</main>
    </>
  );
}

export default function AppLayout({ children }: LayoutProps<"/app">) {
  return (
    <Suspense fallback={<p className="p-4 text-sm text-muted-foreground">Loading…</p>}>
      <Shell>{children}</Shell>
    </Suspense>
  );
}
