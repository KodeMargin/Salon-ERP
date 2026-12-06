import { Narrow } from "../../../view";
import { ManageView } from "../../../manage-view";

export default async function ManageBookingPage({ params, searchParams }: PageProps<"/[slug]/booking/[id]">) {
  const { slug, id } = await params;
  return <Narrow><ManageView slug={slug} base={`/${slug}`} id={id} sp={await searchParams} /></Narrow>;
}
