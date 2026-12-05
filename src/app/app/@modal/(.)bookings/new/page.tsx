import { Suspense } from "react";
import { RouteModal } from "@/components/route-modal";
import { NewBookingForm } from "../../../bookings/new/form";

const LOADING = <div aria-busy="true" aria-label="Loading" className="h-40 animate-pulse rounded-xl bg-muted" />;

/**
 * /app/bookings/new opened from inside the app: same form, in a modal over the current page. The modal opens at once;
 * reading the URL (walk-in or not) happens inside the boundary, so the navigation never waits (instant navigation).
 */
export default function NewBookingModal({ searchParams }: PageProps<"/app/bookings/new">) {
  return (
    <Suspense fallback={<RouteModal title="New booking" description="A walk-in or phone booking.">{LOADING}</RouteModal>}>
      <Modal searchParams={searchParams} />
    </Suspense>
  );
}

async function Modal({ searchParams }: Pick<PageProps<"/app/bookings/new">, "searchParams">) {
  const sp = await searchParams;
  return (
    <RouteModal title={sp.walkin === "1" ? "Walk-in" : "New booking"} description="A walk-in or phone booking.">
      <Suspense fallback={LOADING}>
        <NewBookingForm sp={sp} />
      </Suspense>
    </RouteModal>
  );
}
