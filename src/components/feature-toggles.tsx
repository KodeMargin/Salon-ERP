"use client";

import { useState } from "react";
import { ActionForm, type FormState } from "@/components/action-form";
import { Tag } from "@/components/page-header";
import {
  ALL_FEATURES,
  FEATURES,
  FEATURE_GROUPS,
  dependenciesOf,
  dependentsOf,
  withFeatureDependencies,
  type Feature,
} from "@/lib/features";

type Badge = { text: string; tone?: "tone-sand" | "tone-grey" | "tone-sage" };

type FeatureTogglesProps = {
  name?: string;
  initialEnabled: readonly Feature[];
  /** Features that cannot be toggled (e.g. not included in the salon's plan or disabled globally). */
  locked?: readonly Feature[];
  /** Optional per-feature status tag (e.g. "Off globally", "Off by salon", "Not in plan"). */
  badges?: Partial<Record<Feature, Badge>>;
  disabled?: boolean;
  compact?: boolean;
  onDirtyChange?: (dirty: boolean) => void;
};

function setsEqual(a: Set<Feature>, b: Set<Feature>) {
  if (a.size !== b.size) return false;
  for (const x of a) if (!b.has(x)) return false;
  return true;
}

/**
 * Grouped system-feature checkboxes with automatic parent/child dependency cascading.
 * Submits checked feature keys under `name` (default "feature").
 */
export function FeatureToggles({
  name = "feature",
  initialEnabled,
  locked = [],
  badges = {},
  disabled = false,
  compact = false,
  onDirtyChange,
}: FeatureTogglesProps) {
  const lockedSet = new Set(locked);
  const [baseline] = useState<Set<Feature>>(() => new Set(initialEnabled.filter((f) => !lockedSet.has(f))));
  const [selected, setSelected] = useState<Set<Feature>>(() => new Set(initialEnabled.filter((f) => !lockedSet.has(f))));

  const update = (next: Set<Feature>) => {
    setSelected(next);
    onDirtyChange?.(!setsEqual(next, baseline));
  };

  const toggle = (key: Feature, checked: boolean) => {
    const next = new Set(selected);
    if (checked) {
      for (const f of withFeatureDependencies([...next, key])) {
        if (!lockedSet.has(f)) next.add(f);
      }
    } else {
      next.delete(key);
      for (const dep of dependentsOf(key)) next.delete(dep);
    }
    update(next);
  };

  const selectAll = () => update(new Set(ALL_FEATURES.filter((f) => !lockedSet.has(f))));
  const selectNone = () => update(new Set());

  return (
    <div className="grid gap-4">
      {!disabled && (
        <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
          <span>
            {selected.size} of {ALL_FEATURES.length} enabled
          </span>
          <button type="button" onClick={selectAll} className="underline hover:text-foreground">
            Enable all
          </button>
          <button type="button" onClick={selectNone} className="underline hover:text-foreground">
            Disable all
          </button>
        </div>
      )}
      <div className={`grid gap-4 ${compact ? "" : "md:grid-cols-2"}`}>
        {FEATURE_GROUPS.map(({ group, features }) => (
          <fieldset key={group} className="grid content-start gap-2 rounded-xl bg-muted/40 p-3">
            <legend className="px-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">{group}</legend>
            {features.map((key) => {
              const def = FEATURES[key];
              const isLocked = lockedSet.has(key);
              const isChecked = !isLocked && selected.has(key);
              const deps = dependenciesOf(key);
              const badge = badges[key];
              return (
                <label
                  key={key}
                  className={`flex items-start gap-2.5 rounded-lg p-1.5 text-sm ${
                    isLocked || disabled ? "opacity-60" : "cursor-pointer hover:bg-muted/70"
                  }`}
                >
                  <input
                    type="checkbox"
                    name={name}
                    value={key}
                    checked={isChecked}
                    disabled={disabled || isLocked}
                    onChange={(e) => toggle(key, e.target.checked)}
                    className="mt-0.5 size-4 shrink-0 accent-primary"
                  />
                  <span className="grid min-w-0 gap-0.5">
                    <span className="flex flex-wrap items-center gap-2 font-medium">
                      {def.label}
                      {badge && <Tag tone={badge.tone ?? "tone-grey"}>{badge.text}</Tag>}
                    </span>
                    {!compact && <span className="text-xs text-muted-foreground">{def.description}</span>}
                    {deps.length > 0 && (
                      <span className="text-[11px] text-muted-foreground">
                        Requires: {deps.map((d) => FEATURES[d].label).join(", ")}
                      </span>
                    )}
                  </span>
                </label>
              );
            })}
          </fieldset>
        ))}
      </div>
    </div>
  );
}

/** ActionForm + FeatureToggles with the submit button disabled until a toggle changes. */
export function FeatureTogglesForm({
  action,
  submit,
  ...props
}: Omit<FeatureTogglesProps, "onDirtyChange"> & {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  submit: string;
}) {
  const initialKey = props.initialEnabled.join(",");
  const [state, setState] = useState({ key: initialKey, dirty: false });
  const dirty = state.key === initialKey ? state.dirty : false;
  return (
    <ActionForm action={action} submit={submit} submitDisabled={!dirty}>
      <FeatureToggles key={initialKey} {...props} onDirtyChange={(d) => setState({ key: initialKey, dirty: d })} />
    </ActionForm>
  );
}
