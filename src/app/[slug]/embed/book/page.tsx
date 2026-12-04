import { BookView } from "../../book-view";

export default async function EmbedBookPage({ params, searchParams }: PageProps<"/[slug]/embed/book">) {
  const { slug } = await params;
  return <BookView slug={slug} base={`/${slug}/embed`} sp={await searchParams} />;
}
