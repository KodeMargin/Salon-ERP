export const STATUSES = ["trial", "active", "paused", "cancelled"] as const;

const tone = { trial: "bg-indigo-600", active: "bg-lime-600", paused: "bg-orange-500", cancelled: "bg-zinc-500" } as const;

export const StatusBadge = ({ status }: { status: (typeof STATUSES)[number] }) => (
  <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium text-white capitalize ${tone[status]}`}>{status}</span>
);
