import { Tag } from "@/components/page-header";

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

/** One tone per status (globals.css): the dot in lists, the tint of calendar cards. */
const TONE: Record<string, string> = {
  booked: "tone-slate", confirmed: "tone-sage", arrived: "tone-sand", in_service: "tone-rose",
  completed: "tone-stone", no_show: "tone-clay", cancelled: "tone-grey",
};

/** Tinted card per status (calendar blocks, schedule rows). */
export const STATUS_CARD: Record<string, string> = Object.fromEntries(Object.entries(TONE).map(([k, t]) => [k, `tone-card ${t}`]));

export function StatusPill({ status, className }: { status: string; className?: string }) {
  return <Tag tone={TONE[status] ?? TONE.cancelled} className={className}>{STATUS_LABEL[status] ?? status}</Tag>;
}

/** 1.27: the standard alerts; salons add their own as free text. */
export const ALERTS = ["Allergy", "VIP", "Late payer"];

/** 1.27: a client's alerts (allergy, VIP, late payer, custom), as a banner wherever they're booked. 1.37: what they're allergic to. */
export function Alerts({ alerts, allergies }: { alerts: string[] | null | undefined; allergies?: string | null }) {
  if (!alerts?.length) return null;
  return (
    <p role="note" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-destructive/8 px-3 py-2 text-sm text-destructive">
      <span className="font-medium">Alerts</span>
      {alerts.map((a) => <Tag key={a} tone="tone-red" className="text-sm text-foreground">{a === "Allergy" && allergies ? `Allergy: ${allergies}` : a}</Tag>)}
    </p>
  );
}

/** 1.26: the next step of a visit at the desk. */
export const NEXT_STATUS: Record<string, { status: string; label: string } | undefined> = {
  booked: { status: "arrived", label: "Arrived" },
  confirmed: { status: "arrived", label: "Arrived" },
  arrived: { status: "in_service", label: "Start service" },
  in_service: { status: "completed", label: "Completed" },
};
