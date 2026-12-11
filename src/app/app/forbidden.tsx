import Link from "next/link";
import { Panel } from "@/components/page-header";
import { buttonVariants } from "@/components/ui/button";

/** requirePermission() → forbidden(): the shell and sidebar stay, the page says why. */
export default function Forbidden() {
  return (
    <Panel className="mx-auto grid max-w-md justify-items-center gap-3 py-16 text-center">
      <p className="font-heading text-5xl text-muted-foreground">403</p>
      <h1 className="font-heading text-2xl">You don&apos;t have access to this page</h1>
      <p className="text-sm text-muted-foreground">Either your role doesn&apos;t include it, or this feature is switched off for your salon. Ask your salon owner if you need it.</p>
      <Link href="/app" className={buttonVariants({ variant: "outline" })}>Back to dashboard</Link>
    </Panel>
  );
}
