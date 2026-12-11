import { themeFonts } from "@/app/[slug]/fonts";
import { ActionForm } from "@/components/action-form";
import { PageHeader, Panel } from "@/components/page-header";
import { Button, buttonVariants } from "@/components/ui/button";
import { requireFeaturePermission } from "@/lib/auth/server";
import { withUser } from "@/lib/db";
import { imageUrl, MAX_GALLERY, readSite } from "@/lib/site";
import { cn } from "@/lib/utils";
import { addPhoto, removeCover, removePhoto, removeServicePhoto, saveCover, saveServicePhoto } from "./actions";
import { SiteEditor } from "./editor";
import { ImageUpload } from "@/components/image-upload";

/** The salon's own booking page: theme, photos and sections, with the live page beside them. */
export default async function SitePage() {
  const { user, tenant } = await requireFeaturePermission("site_builder", "settings:update");
  const [t, categories] = await withUser(user.id, async (c) => [
    (await c.query("select slug, brand_color, site from tenants where id = $1", [tenant.id])).rows[0],
    (await c.query<{ id: string; name: string }>("select id, name from service_categories where tenant_id = $1 order by sort_order, name", [tenant.id])).rows,
  ] as const);
  const site = readSite(t.site);
  const thumb = "rounded-lg object-cover ring-1 ring-foreground/[0.07]";

  return (
    // fill + SPLIT (in SiteEditor): on lg+ the header stays put and the settings and the preview scroll on their own.
    <Panel fill className="grid gap-6">
      <PageHeader title="Booking page" back={{ href: "/app/settings", label: "Settings" }}
        description="Choose how your booking page looks and what's on it. The preview follows your changes; Save page publishes them.">
        <a href={`/${t.slug}`} target="_blank" className={buttonVariants({ variant: "outline" })}>Open your page</a>
      </PageHeader>
      {/* themeFonts: the theme cards show each theme's font. contents: the editor stays the Panel's flex child. */}
      <div className={cn(themeFonts, "contents")}>
        <SiteEditor site={site} brandColor={t.brand_color ?? "#6b1f2e"} slug={t.slug} photos={
          <section className="grid gap-4">
            <h2 className="font-medium">Photos</h2>
            <div className="flex flex-wrap items-start gap-4">
              {site.cover
                // eslint-disable-next-line @next/next/no-img-element -- served by /api/logo
                ? <img src={imageUrl(site.cover)} alt="Current cover photo" className={cn(thumb, "aspect-video w-40")} />
                : <span aria-hidden className="grid aspect-video w-40 place-items-center rounded-lg bg-muted text-xs text-muted-foreground">No cover</span>}
              <div className="grid gap-2">
                <p className="text-sm text-muted-foreground">Cover photo: a wide photo of your salon or work. Turn on the Cover section to show it.</p>
                <ImageUpload action={saveCover} label={site.cover ? "Replace cover" : "Upload cover"} />
                {site.cover && <div className="w-fit"><ActionForm action={removeCover} submit="Remove cover" variant="outline"><></></ActionForm></div>}
              </div>
            </div>
            <div className="grid gap-2">
              <p className="text-sm text-muted-foreground">Gallery: up to {MAX_GALLERY} photos ({site.gallery.length} now). Turn on the Gallery section to show them.</p>
              {site.gallery.length > 0 && (
                <ul className="grid grid-cols-4 gap-2 sm:grid-cols-6">
                  {site.gallery.map((key, i) => (
                    <li key={key} className="relative">
                      {/* eslint-disable-next-line @next/next/no-img-element -- served by /api/logo */}
                      <img src={imageUrl(key)} alt={`Gallery photo ${i + 1}`} className={cn(thumb, "aspect-square w-full")} />
                      <form action={removePhoto.bind(null, key)} className="absolute top-1 right-1">
                        <Button type="submit" size="xs" variant="secondary" aria-label={`Remove gallery photo ${i + 1}`}>✕</Button>
                      </form>
                    </li>
                  ))}
                </ul>
              )}
              {site.gallery.length < MAX_GALLERY && <ImageUpload action={addPhoto} label="Add photos" multiple />}
            </div>
            {categories.length > 0 && (
              <div className="grid gap-2">
                <p className="text-sm text-muted-foreground">Service photos: one per category, shown when Services is set to Photo cards.</p>
                <ul className="grid gap-3">
                  {categories.map((cat) => {
                    const key = site.photos[cat.id];
                    return (
                      <li key={cat.id} className="flex flex-wrap items-center gap-3">
                        {key
                          // eslint-disable-next-line @next/next/no-img-element -- served by /api/logo
                          ? <img src={imageUrl(key)} alt={`${cat.name} photo`} className={cn(thumb, "aspect-[4/3] w-20")} />
                          : <span aria-hidden className="aspect-[4/3] w-20 rounded-lg bg-muted" />}
                        <span className="mr-auto min-w-24 font-medium">{cat.name}</span>
                        <ImageUpload action={saveServicePhoto.bind(null, cat.id)} label={<>{key ? "Replace" : "Upload"}<span className="sr-only"> {cat.name} photo</span></>} />
                        {key && (
                          <form action={removeServicePhoto.bind(null, cat.id)}>
                            <Button type="submit" variant="outline" aria-label={`Remove ${cat.name} photo`}>Remove</Button>
                          </form>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </section>
        } />
      </div>
    </Panel>
  );
}
