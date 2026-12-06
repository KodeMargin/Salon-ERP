"use client";

import { useRouter } from "next/navigation";
import { type ReactNode, useRef } from "react";
import { useInstantClose } from "@/components/route-modal";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

/**
 * The booking detail as a centred modal: over the page at /app/bookings/[id] (intercepted, closes with back), or on the
 * calendar or bookings list while ?booking= is in the URL (closes to closeHref). It hides at once; the URL follows.
 */
export function BookingModal({ closeHref, children }: { closeHref?: string; children: ReactNode }) {
  const router = useRouter();
  const [open, onOpenChange] = useInstantClose(() => (closeHref ? router.push(closeHref, { scroll: false }) : router.back()));
  const popup = useRef<HTMLDivElement>(null); // focus the dialog, not its first link (the customer's name)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent ref={popup} initialFocus={popup} className="max-h-[calc(100dvh-2rem)] content-start gap-4 overflow-y-auto p-6 sm:max-w-xl">
        <DialogTitle className="pr-8 font-heading text-2xl font-medium tracking-tight">Booking details</DialogTitle>
        {children}
      </DialogContent>
    </Dialog>
  );
}
