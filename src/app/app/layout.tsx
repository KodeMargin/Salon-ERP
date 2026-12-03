import Link from "next/link";
import { Suspense } from "react";
import { Button } from "@/components/ui/button";
import { getTenantContext } from "@/lib/auth/server";
import { signOut } from "@/app/login/actions";

// The session read sits inside the boundary, per the Cache Components auth guide.
async function Shell({ children }: { children: React.ReactNode }) {
  const { tenant, user, role } = await getTenantContext();
  return (
    <>
      <header className="flex items-center gap-4 border-b px-4 py-3">
        <Link href="/app" className="font-heading text-2xl font-semibold">{tenant.name}</Link>
        {role === "owner" && (
          <>
            <Link href="/app/services" className="text-sm underline-offset-4 hover:underline">Services</Link>
            <Link href="/app/staff" className="text-sm underline-offset-4 hover:underline">Staff</Link>
            <Link href="/app/settings" className="text-sm underline-offset-4 hover:underline">Settings</Link>
          </>
        )}
        <span className="ml-auto text-sm text-muted-foreground">{user.name} · {role}</span>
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
