import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/page-skeleton";
import { brandStyle, getPublicTenant } from "../data";

export async function generateMetadata({ params }: LayoutProps<"/[slug]">): Promise<Metadata> {
  const t = await getPublicTenant((await params).slug);
  return t ? { title: `${t.name} · Book online`, description: t.about ?? `Book an appointment at ${t.name}.` } : {};
}

async function Branded({ params, children }: { params: LayoutProps<"/[slug]">["params"]; children: React.ReactNode }) {
  const t = await getPublicTenant((await params).slug);
  if (!t) notFound();
  return (
    <div style={brandStyle(t.brand_color)} className="flex flex-1 flex-col">
      <header className="border-b-4 border-primary bg-background">
        <Link href={`/${t.slug}`} className="mx-auto flex max-w-xl items-center gap-3 p-4">
          {/* eslint-disable-next-line @next/next/no-img-element -- any https host, set per salon */}
          {t.logo_url && <img src={t.logo_url} alt="" width={48} height={48} className="size-12 rounded-full object-cover" />}
          <span className="font-heading text-2xl font-semibold">{t.name}</span>
        </Link>
      </header>
      <main className="mx-auto w-full max-w-xl flex-1 p-4">{children}</main>
      <footer className="flex flex-wrap justify-center gap-x-4 gap-y-1 p-4 text-xs text-muted-foreground">
        <Link href="/privacy" className="hover:underline">Privacy</Link>
        <Link href="/terms" className="hover:underline">Terms</Link>
        <span>Booking by Aura</span>
        {/* 1.84 cookie notice: true while public pages set no cookies (the auth proxy only runs on /app and /admin) */}
        <span>No cookies or tracking on this page</span>
      </footer>
    </div>
  );
}

export default function PublicLayout({ params, children }: LayoutProps<"/[slug]">) {
  return (
    <Suspense fallback={<div className="mx-auto w-full max-w-xl p-4"><PageSkeleton /></div>}>
      <Branded params={params}>{children}</Branded>
    </Suspense>
  );
}
