import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/page-skeleton";
import { readSite } from "@/lib/site";
import { cn } from "@/lib/utils";
import { getPublicTenant } from "../data";
import { themeFonts } from "../fonts";
import { themeProps } from "../view";

export async function generateMetadata({ params }: LayoutProps<"/[slug]/embed">): Promise<Metadata> {
  const t = await getPublicTenant((await params).slug);
  return t ? { title: `${t.name} · Book online`, robots: { index: false } } : {};
}

/** Inside another site's iframe: no salon header, the host page already has one. */
async function Branded({ params, children }: { params: LayoutProps<"/[slug]/embed">["params"]; children: React.ReactNode }) {
  const t = await getPublicTenant((await params).slug);
  if (!t) notFound();
  const theme = themeProps(readSite(t.site), t.brand_color);
  return (
    <div style={theme.style} className={cn(themeFonts, theme.className)}>
      <main className="flex-1">{children}</main>
      <footer className="flex flex-wrap justify-center gap-x-4 gap-y-1 p-4 text-xs text-muted-foreground">
        <a href="/privacy" target="_blank" className="hover:underline">Privacy</a>
        <a href="/terms" target="_blank" className="hover:underline">Terms</a>
        <a href={`/${t.slug}`} target="_blank" className="hover:underline">Booking by Aura</a>
        {/* 1.84 cookie notice: true while public pages set no cookies (the auth proxy only runs on /app and /admin) */}
        <span>No cookies or tracking on this page</span>
      </footer>
    </div>
  );
}

export default function EmbedLayout({ params, children }: LayoutProps<"/[slug]/embed">) {
  return (
    <Suspense fallback={<div className="mx-auto w-full max-w-xl p-4"><PageSkeleton /></div>}>
      <Branded params={params}>{children}</Branded>
    </Suspense>
  );
}
