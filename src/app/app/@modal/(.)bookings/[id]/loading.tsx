import { BookingModal } from "../../../bookings/booking-modal";

export default function BookingModalLoading() {
  return (
    <BookingModal>
      <div aria-busy="true" aria-label="Loading" className="grid gap-4">
        <div className="h-40 animate-pulse rounded-xl bg-muted" />
        <div className="h-16 animate-pulse rounded-xl bg-muted" />
        <div className="h-16 animate-pulse rounded-xl bg-muted" />
      </div>
    </BookingModal>
  );
}
