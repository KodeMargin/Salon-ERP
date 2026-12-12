"use client";

import { Eye, EyeOff } from "lucide-react";
import { startTransition, useActionState, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { DialogDone } from "@/components/form-dialog";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Autocomplete, AutocompleteItem, Combobox, ComboboxContent, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList } from "@/components/ui/combobox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export type FormState = { error?: string; sent?: boolean; ok?: string } | undefined;
type State = FormState;

/** Serializes all current form values (including file metadata) to detect unsaved edits. */
function formSnapshot(form: HTMLFormElement): string {
  const entries: [string, string][] = [];
  for (const [k, v] of new FormData(form).entries()) {
    entries.push([k, v instanceof File ? `${v.name}:${v.size}:${v.lastModified}` : v]);
  }
  return JSON.stringify(entries);
}

/** True when the form contains user-editable inputs (not just hidden inputs or empty confirmation buttons). */
function hasEditableControls(form: HTMLFormElement): boolean {
  for (const el of Array.from(form.elements)) {
    if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return true;
    if (el instanceof HTMLInputElement && el.type !== "hidden" && el.type !== "submit" && el.type !== "button" && el.type !== "reset") {
      return true;
    }
  }
  return form.querySelector("[role='combobox'], [data-slot='select-trigger']") !== null;
}

/**
 * A server-action form with pending, error, "ok" and "sent" states.
 * Disables its submit button until a field changes whenever the form has editable controls (unless `allowUnchanged` is set).
 * Sized by where it sits, not the screen: once the form is 42rem wide (a page panel, not a dialog or card),
 * Field and SelectField go two to a row (they carry data-field); everything else keeps the full row.
 * Being a size container, it has no width of its own: in a flex row it collapses and its buttons overlap. Put a row of
 * them in a grid instead.
 */
export function ActionForm({
  action,
  submit,
  sentMessage,
  variant,
  submitDisabled,
  allowUnchanged,
  children,
}: {
  action: (state: State, form: FormData) => Promise<State>;
  submit: string;
  sentMessage?: string;
  variant?: "default" | "outline" | "destructive" | "secondary";
  submitDisabled?: boolean;
  /** Keep the submit button enabled even when no field has changed (e.g. login autofill or pre-filled creation forms). */
  allowUnchanged?: boolean;
  children: ReactNode;
}) {
  const [state, formAction, pending] = useActionState(action, undefined);
  const formRef = useRef<HTMLFormElement>(null);
  const baselineRef = useRef<string | null>(null);
  const [tracksDirty, setTracksDirty] = useState(false);
  const [dirty, setDirty] = useState(false);

  const syncDirty = useCallback(() => {
    const form = formRef.current;
    if (!form || baselineRef.current === null) return;
    setDirty(formSnapshot(form) !== baselineRef.current);
  }, []);

  useEffect(() => {
    const form = formRef.current;
    if (!form || allowUnchanged) return;
    let observer: MutationObserver | null = null;
    const raf = requestAnimationFrame(() => {
      const editable = hasEditableControls(form);
      setTracksDirty(editable);
      if (!editable) return;
      baselineRef.current = formSnapshot(form);
      setDirty(false);
      // Catches custom Select / Combobox hidden inputs and dynamically added/removed fields.
      observer = new MutationObserver(syncDirty);
      observer.observe(form, { subtree: true, attributes: true, attributeFilter: ["value", "checked"], childList: true });
    });
    return () => {
      cancelAnimationFrame(raf);
      observer?.disconnect();
    };
  }, [allowUnchanged, syncDirty]);

  // After a successful save, treat the saved values as the new clean baseline.
  useEffect(() => {
    if (!state?.ok || pending || !tracksDirty) return;
    const form = formRef.current;
    if (!form) return;
    const raf = requestAnimationFrame(() => {
      baselineRef.current = formSnapshot(form);
      setDirty(false);
    });
    return () => cancelAnimationFrame(raf);
  }, [state, pending, tracksDirty]);

  // Inside a FormDialog, success closes the dialog; the refreshed page shows the change.
  const done = useContext(DialogDone);
  useEffect(() => { if (state?.ok && done) done(); }, [state, done]);
  if (state?.sent && sentMessage) return <p role="status" className="text-sm">{sentMessage}</p>;
  const unchangedDisabled = tracksDirty && !dirty;
  return (
    <div className="@container">
    <form
      ref={formRef}
      action={formAction} // before hydration React queues the submit (no GET fallback that leaks fields into the URL)
      onInput={syncDirty}
      onChange={syncDirty}
      onSubmit={(e) => {
        // Dispatch by hand so React doesn't reset the fields: a validation error keeps what was typed.
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => formAction(data));
      }}
      className="grid gap-4 @2xl:grid-cols-2 *:col-span-full @2xl:*:data-field:col-span-1"
    >
      {children}
      {state?.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
      {state?.ok && !pending && <p role="status" className="text-sm text-muted-foreground wrap-anywhere">{/* long invite links */}{state.ok}</p>}
      <Button type="submit" variant={variant} disabled={pending || submitDisabled || unchangedDisabled} className="@2xl:min-w-40 @2xl:justify-self-start">
        {pending ? "Please wait…" : submit}
      </Button>
    </form>
    </div>
  );
}

export function Field({ label, type, className, ...props }: { label: string } & React.ComponentProps<"input"> & { name: string }) {
  const [visible, setVisible] = useState(false);
  const isPassword = type === "password";
  const inputId = props.id ?? props.name;
  return (
    <div data-field className="grid min-w-0 gap-2">
      <Label htmlFor={inputId}>{label}</Label>
      {isPassword ? (
        <div className="relative">
          <Input id={inputId} type={visible ? "text" : "password"} className={cn(className, "pr-9")} {...props} />
          <button
            type="button"
            onClick={() => setVisible((v) => !v)}
            aria-label={visible ? "Hide password" : "Show password"}
            aria-pressed={visible}
            className="absolute inset-y-0 right-0 flex items-center px-2.5 text-muted-foreground transition-colors hover:text-foreground focus-visible:text-foreground focus-visible:outline-none"
          >
            {visible ? <EyeOff aria-hidden className="size-4" /> : <Eye aria-hidden className="size-4" />}
          </button>
        </div>
      ) : (
        <Input id={inputId} type={type} className={className} {...props} />
      )}
    </div>
  );
}

type Option = { value: string; label: string };

/**
 * Themed dropdown (no native <select>). Long lists (time zones, currencies, countries) get a type-to-search combobox.
 * Submits through a hidden input called `name`, so plain forms and server actions read it like a select.
 */
export function SelectField({ label, name, options, defaultValue, placeholder, hideLabel, className, disabled, required }: {
  label: string;
  name: string;
  options: Option[];
  defaultValue?: string;
  placeholder?: string;
  hideLabel?: boolean;
  className?: string;
  disabled?: boolean;
  required?: boolean;
}) {
  const id = useId();
  // Like a native select: nothing chosen means the first option, unless a placeholder is given for an empty initial state.
  const matched = defaultValue !== undefined && !(placeholder && defaultValue === "")
    ? options.find((o) => o.value === defaultValue)
    : undefined;
  const initial = placeholder ? (matched ?? null) : (matched ?? options[0]);
  const trigger = "h-9 w-full min-w-0 rounded-lg border-input bg-card px-3 text-sm";

  return (
    <div data-field className={cn("grid min-w-0 gap-2", className)}>
      <Label id={`${id}-label`} className={hideLabel ? "sr-only" : undefined}>{label}</Label>
      {options.length > 15 ? (
        <Combobox
          name={name}
          items={options}
          // A defaultValue that matches nothing (e.g. "") leaves it empty, showing the placeholder.
          defaultValue={defaultValue === undefined ? initial : options.find((o) => o.value === defaultValue) ?? null}
          itemToStringLabel={(o: Option) => o.label}
          itemToStringValue={(o: Option) => o.value}
          isItemEqualToValue={(a: Option, b: Option) => a.value === b.value}
          disabled={disabled}
          required={required}
          autoHighlight
        >
          <ComboboxInput aria-labelledby={`${id}-label`} placeholder={placeholder ?? "Type to search…"} onFocus={(e) => e.currentTarget.select()} className={cn(trigger, "px-0")} />
          <ComboboxContent className="rounded-xl p-1">
            <ComboboxEmpty>No matches.</ComboboxEmpty>
            <ComboboxList>
              {(o: Option) => <ComboboxItem key={o.value} value={o}>{o.label}</ComboboxItem>}
            </ComboboxList>
          </ComboboxContent>
        </Combobox>
      ) : (
        <Select name={name} items={options} defaultValue={initial?.value ?? null} disabled={disabled} required={required}>
          <SelectTrigger aria-labelledby={`${id}-label`} className={trigger}>
            <SelectValue placeholder={placeholder} />
          </SelectTrigger>
          <SelectContent className="rounded-xl p-1" alignItemWithTrigger={false}>
            {options.map((o) => <SelectItem key={o.value} value={o.value} className="py-1.5">{o.label}</SelectItem>)}
          </SelectContent>
        </Select>
      )}
    </div>
  );
}

/**
 * Free text with themed suggestions (no native <datalist>): pick one or type something new, e.g. a category.
 * Submits the typed text under `name`, like a plain input.
 */
export function SuggestField({ label, name, suggestions, defaultValue, placeholder, maxLength, newHint, id }: {
  label: string;
  name: string;
  suggestions: string[];
  defaultValue?: string;
  placeholder?: string;
  maxLength?: number;
  /** Shown when the typed text matches no suggestion. */
  newHint?: string;
  id?: string;
}) {
  const auto = useId();
  return (
    <div data-field className="grid gap-2">
      <Label htmlFor={id ?? auto}>{label}</Label>
      <Autocomplete items={suggestions} defaultValue={defaultValue} openOnInputClick autoHighlight>
        <ComboboxInput id={id ?? auto} name={name} placeholder={placeholder} maxLength={maxLength}
          className="h-9 w-full rounded-lg border-input bg-card px-0 text-sm" />
        <ComboboxContent className="rounded-xl p-1">
          {newHint && <ComboboxEmpty>{newHint}</ComboboxEmpty>}
          <ComboboxList>
            {(s: string) => <AutocompleteItem key={s} value={s}>{s}</AutocompleteItem>}
          </ComboboxList>
        </ComboboxContent>
      </Autocomplete>
    </div>
  );
}

export function AuthCard({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <main className="flex flex-1 items-center justify-center p-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle className="font-heading text-3xl">{title}</CardTitle>
          {description && <CardDescription>{description}</CardDescription>}
        </CardHeader>
        <CardContent>{children}</CardContent>
      </Card>
    </main>
  );
}
