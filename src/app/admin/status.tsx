import { Tag } from "@/components/page-header";

export const STATUSES = ["trial", "active", "paused", "cancelled"] as const;

const tone = { trial: "tone-slate", active: "tone-sage", paused: "tone-clay", cancelled: "tone-grey" } as const;

export const StatusBadge = ({ status }: { status: (typeof STATUSES)[number] }) => (
  <Tag tone={tone[status]} className="capitalize">{status}</Tag>
);
