import Link from "next/link";
import { Suspense } from "react";
import { Button } from "@/components/ui/button";
import { requireAdmin } from "@/lib/auth/server";
import { signOut } from "@/app/login/actions";

async function Guard({ children }: { children: React.ReactNode }) {
  const admin = await requireAdmin();
  return (
    <>
      <header className="flex items-center gap-4 border-b px-4 py-3">
        <Link href="/admin/tenants" className="font-heading text-2xl font-semibold">Aura admin</Link>
        <span className="ml-auto text-sm text-muted-foreground">{admin.email}</span>
        <form action={signOut}><Button type="submit" variant="ghost" size="sm">Sign out</Button></form>
      </header>
      {children}
    </>
  );
}

export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <Suspense>
      <Guard>{children}</Guard>
    </Suspense>
  );
}
