import { SalonView } from "../salon-view";

export default async function SalonPage({ params }: PageProps<"/[slug]">) {
  const { slug } = await params;
  return <SalonView slug={slug} base={`/${slug}`} />;
}
