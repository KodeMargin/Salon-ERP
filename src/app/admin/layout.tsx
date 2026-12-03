import { Suspense } from "react";
import { requireAdmin } from "@/lib/auth/server";

async function Guard({ children }: { children: React.ReactNode }) {
  await requireAdmin();
  return children;
}

export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <Suspense>
      <Guard>{children}</Guard>
    </Suspense>
  );
}
