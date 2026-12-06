"use client";

import { useRouter } from "next/navigation";
import { type ReactNode, startTransition, useLayoutEffect, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

/**
 * A route modal's open state: closing hides it at once and navigates in the background. Next keeps a route it leaves
 * hidden with its state (Activity), so it's reset to open when hidden; otherwise coming back finds it closed.
 */
export function useInstantClose(navigate: () => void) {
  const [open, setOpen] = useState(true);
  useLayoutEffect(() => () => setOpen(true), []);
  return [open, (o: boolean) => { if (!o) { setOpen(false); startTransition(navigate); } }] as const;
}

/**
 * The modal half of an intercepted route (app/…/@modal/(.)x): opened by a client-side <Link>,
 * closed with router.back(). A refresh or a shared link shows the full page instead. It hides at once; the URL follows.
 */
export function RouteModal({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }) {
  const router = useRouter();
  const [open, onOpenChange] = useInstantClose(() => router.back());
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] gap-5 overflow-y-auto rounded-2xl p-6 sm:max-w-lg">
        <div className="grid gap-1 pr-8">
          <DialogTitle className="text-2xl font-medium">{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </div>
        {children}
      </DialogContent>
    </Dialog>
  );
}
