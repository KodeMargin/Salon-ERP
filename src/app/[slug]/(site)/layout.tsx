import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/page-skeleton";
import { readSite } from "@/lib/site";
import { getPublicTenant } from "../data";
import { themeFonts } from "../fonts";
import { pageTenant, SiteFrame } from "../view";

export async function generateMetadata({ params }: LayoutProps<"/[slug]">): Promise<Metadata> {
  const t = await getPublicTenant((await params).slug);
  return t ? { title: `${t.name} · Book online`, description: t.about ?? `Book an appointment at ${t.name}.` } : {};
}

async function Branded({ params, children }: { params: LayoutProps<"/[slug]">["params"]; children: React.ReactNode }) {
  const t = await getPublicTenant((await params).slug);
  if (!t) notFound();
  return <SiteFrame t={pageTenant(t)} site={readSite(t.site)} brandColor={t.brand_color} className={themeFonts}>{children}</SiteFrame>;
}

export default function PublicLayout({ params, children }: LayoutProps<"/[slug]">) {
  return (
    <Suspense fallback={<div className="mx-auto w-full max-w-xl p-4"><PageSkeleton /></div>}>
      <Branded params={params}>{children}</Branded>
    </Suspense>
  );
}
