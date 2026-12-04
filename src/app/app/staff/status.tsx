import { Field } from "@/components/action-form";

/** Must match staff_time_off_status_check (011_staff_inventory.sql). */
export const TIME_OFF: Record<string, { label: string; tone: string }> = {
  pending: { label: "Waiting for approval", tone: "tone-clay" },
  approved: { label: "Approved", tone: "tone-sage" },
  rejected: { label: "Declined", tone: "tone-grey" },
};

/** The time-off form's fields, read by insertTimeOff() in ./actions.ts. */
export function TimeOffFields({ timezone }: { timezone: string }) {
  return (
    <>
      <p className="text-muted-foreground">Leave the times blank for whole days. Times are in {timezone.replaceAll("_", " ")}.</p>
      <div className="grid grid-cols-2 gap-2">
        <Field label="From" name="fromDate" type="date" required />
        <Field label="Start time" name="fromTime" type="time" />
        <Field label="To (blank = same day)" name="toDate" type="date" />
        <Field label="End time" name="toTime" type="time" />
      </div>
      <Field label="Reason (optional)" name="reason" placeholder="Leave, appointment, holiday…" maxLength={200} />
    </>
  );
}
