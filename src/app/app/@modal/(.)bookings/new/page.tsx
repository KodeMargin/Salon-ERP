import { Suspense } from "react";
import { RouteModal } from "@/components/route-modal";
import { NewBookingForm } from "../../../bookings/new/form";

/** /app/bookings/new opened from inside the app: same form, in a modal over the current page. */
export default function NewBookingModal() {
  return (
    <RouteModal title="New booking" description="A walk-in or phone booking.">
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
        <NewBookingForm />
      </Suspense>
    </RouteModal>
  );
}
