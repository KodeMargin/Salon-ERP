import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";

/** Unmatched URLs, unknown salon links and every notFound() call. Sent with every route, so no client code here. */
export default function NotFound() {
  return (
    <main className="mx-auto grid max-w-md justify-items-center gap-3 px-4 py-24 text-center">
      <p className="font-heading text-5xl text-muted-foreground">404</p>
      <h1 className="font-heading text-2xl">Page not found</h1>
      <p className="text-sm text-muted-foreground">
        The link may be mistyped, or the page was moved or deleted. Looking for a salon? Check the booking link they gave you.
      </p>
      <Link href="/" className={buttonVariants({ variant: "outline" })}>Go to the home page</Link>
    </main>
  );
}
