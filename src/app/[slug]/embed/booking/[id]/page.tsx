import { Narrow } from "../../../view";
import { ManageView } from "../../../manage-view";

export default async function EmbedManagePage({ params, searchParams }: PageProps<"/[slug]/embed/booking/[id]">) {
  const { slug, id } = await params;
  return <Narrow><ManageView slug={slug} base={`/${slug}/embed`} id={id} sp={await searchParams} /></Narrow>;
}
