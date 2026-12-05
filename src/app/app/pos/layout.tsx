import { Suspense } from "react";
import { getTenantContext } from "@/lib/auth/server";
import type { Permission } from "@/lib/auth/permissions";
import { PosTabs } from "./tabs";

/** One place for the desk: Checkout · Sales · Cash drawer. Each page still checks its own permission. */
const TABS: { href: string; label: string; perm: Permission }[] = [
  { href: "/app/pos", label: "Checkout", perm: "sales:create" },
  { href: "/app/pos/sales", label: "Sales", perm: "sales:view" },
  { href: "/app/pos/cash", label: "Cash drawer", perm: "cash:close" },
];

async function Tabs() {
  const { can } = await getTenantContext();
  return <PosTabs tabs={TABS.filter((t) => can(t.perm)).map(({ href, label }) => ({ href, label }))} />;
}

export default function PosLayout({ children }: LayoutProps<"/app/pos">) {
  return (
    <div className="grid gap-4">
      {/* The session read sits inside the boundary, per the Cache Components auth guide. */}
      <Suspense><Tabs /></Suspense>
      {children}
    </div>
  );
}
