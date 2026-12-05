"use client";

import { usePathname } from "next/navigation";
import { Segmented } from "@/components/page-header";

/** The POS section's tabs; Checkout is the section root, so it matches exactly. */
export function PosTabs({ tabs }: { tabs: { href: string; label: string }[] }) {
  const path = usePathname();
  if (tabs.length < 2) return null;
  return (
    <div data-tabs className="flex">
      <Segmented label="Point of sale" options={tabs.map((t) => ({ ...t, active: t.href === "/app/pos" ? path === t.href : path.startsWith(t.href) }))} />
    </div>
  );
}
