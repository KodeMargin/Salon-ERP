import { RouteModal } from "@/components/route-modal";

export default function NewBookingModalLoading() {
  return (
    <RouteModal title="New booking">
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
    </RouteModal>
  );
}
