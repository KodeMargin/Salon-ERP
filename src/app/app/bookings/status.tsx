import { cn } from "cn";

/** Every booking status, in the order of a visit. Must match bookings_status_check (006_schema_decisions.sql). */
export const STATUS_LABEL: Record<string, string> = {
  booked: "Booked", confirmed: "Confirmed", arrived: "Arrived", in_service: "In service",
  completed: "Completed", no_show: "No-show", cancelled: "Cancelled",
};
export const STATUSES = Object.keys(STATUS_LABEL) as [string, ...string[]];
/** Not started yet: can still be moved, and cancelling it emails the customer. */
export const UPCOMING = ["booked", "confirmed"];
/** Holds the staff member's time (the no_overlap rule): the visit hasn't ended. */
export const OPEN = [...UPCOMING, "arrived", "in_service"];

/** Pastel card per status (calendar blocks, schedule rows). */
export const STATUS_CARD: Record<string, string> = {
  booked: "bg-sky-100 border-sky-200 hover:bg-sky-200/70",
  confirmed: "bg-lime-100 border-lime-200 hover:bg-lime-200/70",
  arrived: "bg-amber-100 border-amber-200 hover:bg-amber-200/70",
  in_service: "bg-violet-100 border-violet-200 hover:bg-violet-200/70",
  completed: "bg-indigo-100 border-indigo-200 hover:bg-indigo-200/70",
  no_show: "bg-orange-100 border-orange-200 hover:bg-orange-200/70",
  cancelled: "bg-zinc-100 border-zinc-200 hover:bg-zinc-200/70",
};

const PILL: Record<string, string> = {
  booked: "bg-sky-600 text-white",
  confirmed: "bg-lime-600 text-white",
  arrived: "bg-amber-500 text-white",
  in_service: "bg-violet-600 text-white",
  completed: "bg-indigo-700 text-white",
  no_show: "bg-orange-500 text-white",
  cancelled: "bg-zinc-500 text-white",
};

export function StatusPill({ status, className }: { status: string; className?: string }) {
  return (
    <span className={cn("inline-flex w-fit items-center rounded-full px-2 py-0.5 text-[11px] leading-4 font-medium", PILL[status] ?? PILL.cancelled, className)}>
      {STATUS_LABEL[status] ?? status}
    </span>
  );
}
