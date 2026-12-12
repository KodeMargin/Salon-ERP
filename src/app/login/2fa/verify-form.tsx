"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { Field } from "@/components/action-form";
import { Button, buttonVariants } from "@/components/ui/button";
import { verifyTwoFactor, type TwoFactorState } from "./actions";

export function TwoFactorForm({ enrolled, next }: { enrolled: boolean; next: string }) {
  const [state, action, pending] = useActionState<TwoFactorState, FormData>(verifyTwoFactor, undefined);
  const [copied, setCopied] = useState(false);

  if (state?.codes?.length) {
    const text = state.codes.join("\n");
    return (
      <div className="grid gap-4">
        <p role="status" className="text-sm font-medium text-emerald-700 dark:text-emerald-400">
          Two-factor authentication is now on.
        </p>
        <p className="text-sm text-muted-foreground">
          Save these one-time backup codes somewhere safe. If you lose your phone, you can sign in with any of them (each code works once).
        </p>
        <ul className="grid grid-cols-2 gap-2 rounded-lg border bg-muted/50 p-3 font-mono text-sm">
          {state.codes.map((c) => <li key={c} className="text-center tracking-wider">{c}</li>)}
        </ul>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => { navigator.clipboard?.writeText(text); setCopied(true); }}
          >
            {copied ? "Copied" : "Copy codes"}
          </Button>
          <Link href={state.next ?? next} className={buttonVariants({ size: "sm", className: "ml-auto" })}>
            I&apos;ve saved them — Continue
          </Link>
        </div>
      </div>
    );
  }

  return (
    <form action={action} className="grid gap-4">
      <input type="hidden" name="next" value={next} />
      <Field
        label={enrolled ? "6-digit code or backup code" : "6-digit code"}
        name="code"
        inputMode={enrolled ? "text" : "numeric"}
        autoComplete="one-time-code"
        placeholder={enrolled ? "123456 or XXXX-XXXX" : "123456"}
        maxLength={12}
        required
        autoFocus
      />
      {state?.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
      <Button type="submit" disabled={pending}>
        {pending ? "Checking…" : enrolled ? "Continue" : "Turn on two-factor"}
      </Button>
    </form>
  );
}
