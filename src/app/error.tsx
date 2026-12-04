"use client";

import { Button } from "@/components/ui/button";

/**
 * Catches errors in /app and /admin, layouts included (e.g. getSession() when Neon Auth is unreachable).
 * Production hides the message, so the text stays generic.
 */
export default function Error({ retry }: { error: unknown; retry: () => void }) {
  return (
    <div className="mx-auto grid max-w-md justify-items-center gap-3 px-4 py-24 text-center">
      <h1 className="font-heading text-2xl">Something went wrong</h1>
      <p className="text-sm text-muted-foreground">Check your connection and try again. You&apos;re still signed in.</p>
      <Button onClick={() => retry()}>Try again</Button>
    </div>
  );
}
