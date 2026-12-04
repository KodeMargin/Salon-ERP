import { ManageView } from "../../../manage-view";

export default async function EmbedManagePage({ params, searchParams }: PageProps<"/[slug]/embed/booking/[id]">) {
  const { slug, id } = await params;
  return <ManageView slug={slug} base={`/${slug}/embed`} id={id} sp={await searchParams} />;
}
