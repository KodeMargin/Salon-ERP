"use client";

import { startTransition, useActionState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export type FormState = { error?: string; sent?: boolean; ok?: string } | undefined;
type State = FormState;

/** A server-action form with pending, error, "ok" and "sent" states. */
export function ActionForm({
  action,
  submit,
  sentMessage,
  children,
}: {
  action: (state: State, form: FormData) => Promise<State>;
  submit: string;
  sentMessage?: string;
  children: ReactNode;
}) {
  const [state, formAction, pending] = useActionState(action, undefined);
  if (state?.sent && sentMessage) return <p role="status" className="text-sm">{sentMessage}</p>;
  return (
    <form
      action={formAction} // before hydration React queues the submit (no GET fallback that leaks fields into the URL)
      onSubmit={(e) => {
        // Dispatch by hand so React doesn't reset the fields: a validation error keeps what was typed.
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => formAction(data));
      }}
      className="grid gap-4"
    >
      {children}
      {state?.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
      {state?.ok && !pending && <p role="status" className="text-sm text-muted-foreground wrap-anywhere">{/* long invite links */}{state.ok}</p>}
      <Button type="submit" disabled={pending}>{pending ? "Please wait…" : submit}</Button>
    </form>
  );
}

export function Field({ label, ...props }: { label: string } & React.ComponentProps<"input"> & { name: string }) {
  return (
    <div className="grid gap-2">
      <Label htmlFor={props.id ?? props.name}>{label}</Label>
      <Input id={props.name} {...props} />
    </div>
  );
}

const selectClass =
  "h-8 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30";

export function SelectField({
  label,
  options,
  ...props
}: { label: string; name: string; options: { value: string; label: string }[] } & React.ComponentProps<"select">) {
  return (
    <div className="grid gap-2">
      <Label htmlFor={props.name}>{label}</Label>
      <select id={props.name} className={selectClass} {...props}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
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
