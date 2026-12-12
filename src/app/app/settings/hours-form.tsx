import { ActionForm } from "@/components/action-form";
import { WEEK } from "@/lib/format";
import { saveHours } from "./actions";

/** Opening hours per weekday; also the wizard's hours step (1.02). */
export function HoursForm({ hours, timezone }: { hours: { weekday: number; open: string; close: string }[]; timezone: string }) {
  return (
    <ActionForm action={saveHours} submit="Save hours" allowUnchanged={hours.length === 0}>
      <p className="text-muted-foreground">Times are in {timezone.replaceAll("_", " ")}. Untick a day to close it.</p>
      {WEEK.map(([d, name]) => {
        const h = hours.find((r) => r.weekday === d);
        return (
          <fieldset key={d} className="grid grid-cols-[7rem_1fr_1fr] items-center gap-2 sm:grid-cols-[8rem_9rem_9rem]">
            <label className="flex items-center gap-2">
              <input type="checkbox" name={`open_${d}`} defaultChecked={hours.length ? !!h : d !== 0 /* none set yet: Monday to Saturday */} className="size-4 accent-primary" />
              {name}
            </label>
            <input type="time" name={`from_${d}`} aria-label={`${name} opens`} defaultValue={h?.open ?? "09:00"} className="h-8 rounded-lg border border-input bg-card shadow-[0_1px_2px_rgb(60_20_30/0.04)] px-2" />
            <input type="time" name={`to_${d}`} aria-label={`${name} closes`} defaultValue={h?.close ?? "18:00"} className="h-8 rounded-lg border border-input bg-card shadow-[0_1px_2px_rgb(60_20_30/0.04)] px-2" />
          </fieldset>
        );
      })}
    </ActionForm>
  );
}

