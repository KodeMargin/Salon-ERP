import { BookView } from "../../book-view";

export default async function BookPage({ params, searchParams }: PageProps<"/[slug]/book">) {
  const { slug } = await params;
  return <BookView slug={slug} base={`/${slug}`} sp={await searchParams} />;
}
