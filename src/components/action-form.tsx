"use client";

import { useActionState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type State = { error?: string; sent?: boolean } | undefined;

/** A server-action form with pending, error and "sent" states. */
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
    <form action={formAction} className="grid gap-4">
      {children}
      {state?.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
      <Button type="submit" disabled={pending}>{pending ? "Please wait…" : submit}</Button>
    </form>
  );
}

export function Field({ label, ...props }: { label: string } & React.ComponentProps<"input"> & { name: string }) {
  return (
    <div className="grid gap-2">
      <Label htmlFor={props.name}>{label}</Label>
      <Input id={props.name} {...props} />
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
