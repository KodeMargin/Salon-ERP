import { cn } from "cn";

export const STATUS_LABEL: Record<string, string> = { confirmed: "Confirmed", completed: "Completed", no_show: "No-show", cancelled: "Cancelled" };

/** Pastel card per status (calendar blocks, schedule rows). */
export const STATUS_CARD: Record<string, string> = {
  confirmed: "bg-lime-100 border-lime-200 hover:bg-lime-200/70",
  completed: "bg-indigo-100 border-indigo-200 hover:bg-indigo-200/70",
  no_show: "bg-orange-100 border-orange-200 hover:bg-orange-200/70",
  cancelled: "bg-zinc-100 border-zinc-200 hover:bg-zinc-200/70",
};

const PILL: Record<string, string> = {
  confirmed: "bg-lime-600 text-white",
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
