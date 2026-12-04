import { Suspense } from "react";
import { RouteModal } from "@/components/route-modal";
import { NewBookingForm } from "../../../bookings/new/form";

/** /app/bookings/new opened from inside the app: same form, in a modal over the current page. */
export default async function NewBookingModal({ searchParams }: PageProps<"/app/bookings/new">) {
  const sp = await searchParams;
  return (
    <RouteModal title={sp.walkin === "1" ? "Walk-in" : "New booking"} description="A walk-in or phone booking.">
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
        <NewBookingForm sp={sp} />
      </Suspense>
    </RouteModal>
  );
}
