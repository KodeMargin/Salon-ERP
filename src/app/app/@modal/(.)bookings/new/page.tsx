import { Suspense } from "react";
import { RouteModal } from "@/components/route-modal";
import { NewBookingForm } from "../../../bookings/new/form";

const LOADING = (
  <div aria-busy="true" aria-label="Loading" className="grid gap-4">
    <div className="grid grid-cols-[3fr_2fr] gap-2">
      <div className="h-9 animate-pulse rounded-lg bg-muted" />
      <div className="h-9 animate-pulse rounded-lg bg-muted" />
    </div>
    <div className="grid grid-cols-2 gap-2">
      <div className="h-9 animate-pulse rounded-lg bg-muted" />
      <div className="h-9 animate-pulse rounded-lg bg-muted" />
    </div>
    <div className="h-9 animate-pulse rounded-lg bg-muted" />
    <div className="h-9 animate-pulse rounded-lg bg-muted" />
  </div>
);

/**
 * /app/bookings/new opened from inside the app: same form, in a modal over the current page.
 * RouteModal stays mounted outside Suspense so the dialog opens immediately without remounting.
 */
export default function NewBookingModal({ searchParams }: PageProps<"/app/bookings/new">) {
  return (
    <RouteModal title="New booking">
      <Suspense fallback={LOADING}>
        <Body searchParams={searchParams} />
      </Suspense>
    </RouteModal>
  );
}

async function Body({ searchParams }: Pick<PageProps<"/app/bookings/new">, "searchParams">) {
  const sp = await searchParams;
  return <NewBookingForm sp={sp} />;
}
