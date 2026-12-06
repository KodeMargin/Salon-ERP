import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/server";
import { readSite } from "@/lib/site";
import { getPublicTenant } from "../data";
import { themeFonts } from "../fonts";
import { loadPage } from "../salon-view";
import { pageTenant } from "../view";
import { LivePreview } from "./live";

export const metadata: Metadata = { robots: { index: false } };

/**
 * The booking-page editor's preview (/app/settings/site frames it). Loads the page's data once; the editor then posts
 * each change to LivePreview, which re-renders in place, so unsaved edits show without saving or reloading.
 * Only for the salon's own staff who can edit it.
 */
export default async function PreviewPage({ params }: PageProps<"/[slug]/preview">) {
  const { slug } = await params;
  const { tenant } = await requirePermission("settings:update");
  if (tenant.slug !== slug) notFound();
  const t = await getPublicTenant(slug);
  if (!t) notFound();
  const site = readSite(t.site);
  return (
    // contents: the theme's font variables reach the page without a box of their own
    <div className={`${themeFonts} contents`}>
      <LivePreview t={pageTenant(t)} site={site} brandColor={t.brand_color} data={await loadPage(t, site, true)} />
    </div>
  );
}
