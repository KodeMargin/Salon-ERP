import { Suspense } from "react";
import { z } from "zod";
import { requireFeaturePermission } from "@/lib/auth/server";
import { BookingModal } from "../../../bookings/booking-modal";
import { BookingDetail } from "../../../bookings/panel";

const LOADING = (
  <div aria-busy="true" aria-label="Loading" className="grid gap-4">
    <div className="h-40 animate-pulse rounded-xl bg-muted" />
    <div className="h-16 animate-pulse rounded-xl bg-muted" />
    <div className="h-16 animate-pulse rounded-xl bg-muted" />
  </div>
);

/**
 * /app/bookings/[id] opened from inside the app: the booking in a modal over the current page. Only this slot renders,
 * not the page under it, and the modal opens at once while the booking loads inside the boundary.
 */
export default function BookingModalPage({ params }: PageProps<"/app/bookings/[id]">) {
  return (
    <BookingModal>
      <Suspense fallback={LOADING}><Detail params={params} /></Suspense>
    </BookingModal>
  );
}

async function Detail({ params }: Pick<PageProps<"/app/bookings/[id]">, "params">) {
  const [ctx, { id }] = await Promise.all([requireFeaturePermission("bookings", "bookings:view", "my-bookings:view"), params]);
  if (!z.uuid().safeParse(id).success) return <p className="text-muted-foreground">This booking doesn&apos;t exist.</p>;
  return <BookingDetail id={id} ctx={ctx} />;
}
