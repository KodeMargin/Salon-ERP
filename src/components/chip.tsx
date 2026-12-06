import { Check } from "lucide-react";

/** A tick box drawn as a pill: for picking several people or things at once. */
export function Chip({ name, value, label, defaultChecked }: { name: string; value: string; label: string; defaultChecked?: boolean }) {
  return (
    <label className="group relative inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors has-checked:border-primary has-checked:bg-primary/10 has-focus-visible:ring-3 has-focus-visible:ring-ring/50">
      <input type="checkbox" name={name} value={value} defaultChecked={defaultChecked} className="sr-only" />
      <Check aria-hidden className="hidden size-3.5 text-primary group-has-checked:block" />
      {label}
    </label>
  );
}
