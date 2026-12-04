"use client";

import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

/**
 * The modal half of an intercepted route (app/…/@modal/(.)x): opened by a client-side <Link>,
 * closed with router.back(). A refresh or a shared link shows the full page instead.
 */
export function RouteModal({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }) {
  const router = useRouter();
  return (
    <Dialog open onOpenChange={(open) => !open && router.back()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] gap-5 overflow-y-auto rounded-3xl p-6 sm:max-w-lg">
        <div className="grid gap-1 pr-8">
          <DialogTitle className="text-xl font-semibold text-primary">{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </div>
        {children}
      </DialogContent>
    </Dialog>
  );
}
