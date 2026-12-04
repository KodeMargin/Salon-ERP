import { SalonView } from "../salon-view";

/** 1.34: the booking page for other sites to frame (next.config.ts allows framing under /[slug]/embed only). */
export default async function EmbedSalonPage({ params }: PageProps<"/[slug]/embed">) {
  const { slug } = await params;
  return <SalonView slug={slug} base={`/${slug}/embed`} />;
}
