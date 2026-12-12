"use client";

import { ArrowRight, Check, Loader2, Mail, MessageSquarePlus, Pencil, Phone, ShieldAlert, User } from "lucide-react";
import Link from "next/link";
import { startTransition, useActionState, useState, type ReactNode } from "react";
import { Field, SelectField, type FormState } from "@/components/action-form";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

/**
 * The last two steps on one form: the details, then "Review" shows everything once more before "Confirm booking".
 * The details never go in the URL, so both phases are client state; the fields stay mounted (hidden) while reviewing,
 * so the confirm submit sends them. Field names are what book() reads.
 */
export function ConfirmForm({ action, countries, defaultCountry, heading, salon, summary, policy, terms, footnote, retime }: {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  countries: { value: string; label: string }[];
  defaultCountry: string;
  heading: string; // the h1 classes
  salon: string;
  summary: ReactNode; // the booking, server-rendered
  policy: string | null;
  terms: string | null;
  footnote: ReactNode;
  retime: string; // back to the times, when the slot was taken meanwhile
}) {
  const [state, run, pending] = useActionState(action, undefined);
  const [review, setReview] = useState<Record<string, string> | null>(null);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        if (!review) {
          setReview(Object.fromEntries([...data].map(([k, v]) => [k, String(v)])));
          window.scrollTo({ top: 0, behavior: "smooth" });
        } else startTransition(() => run(data));
      }}
      className="grid gap-6"
    >
      <div className="grid gap-1.5">
        <h1 className={heading}>{review ? "Check and confirm" : "Your details"}</h1>
        <p className="text-sm text-muted-foreground sm:text-base">
          {review
            ? "Double-check your contact details and appointment summary before confirming."
            : "We'll send your booking confirmation and manage link to your email. No account needed."}
        </p>
      </div>

      <div hidden={!!review} className="grid gap-5 rounded-2xl border border-border/80 bg-card p-5 shadow-panel sm:p-6">
        <Field label="Full name" name="name" autoComplete="name" required maxLength={100} />
        <Field label="Email" name="email" type="email" autoComplete="email" required maxLength={200} />
        <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <SelectField label="Country code" name="phoneCountry" options={countries} defaultValue={defaultCountry} />
          <Field label="Phone" name="phone" type="tel" autoComplete="tel-national" required maxLength={30} />
        </div>
        <details className="group rounded-xl border border-border/70 bg-muted/30 px-4 py-3">
          <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground [&::-webkit-details-marker]:hidden">
            <MessageSquarePlus aria-hidden className="size-4 text-primary" />
            <span>Add a note for the salon (optional)</span>
          </summary>
          <div className="grid gap-2 pt-3">
            <Label htmlFor="note" className="sr-only">Note for the salon</Label>
            <Textarea id="note" name="note" rows={3} maxLength={500} placeholder="Anything they should know, e.g. allergies or the look you want" />
          </div>
        </details>
        {/* 1.41: optional marketing opt-in per channel; the booking itself never depends on it. */}
        <fieldset className="grid gap-2.5 border-t border-border/70 pt-4 text-sm">
          <legend className="mb-2 text-xs font-medium text-muted-foreground">Send me news and offers from {salon} by (optional)</legend>
          <div className="flex flex-wrap gap-2.5">
            {[["email", "Email"], ["sms", "SMS"], ["whatsapp", "WhatsApp"]].map(([v, label]) => (
              <label key={v} className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-border/80 bg-background px-3.5 py-2 text-xs font-medium transition-colors hover:border-primary/40 has-checked:border-primary has-checked:bg-primary/[0.07]">
                <input type="checkbox" name="consent" value={v} className="size-3.5 accent-primary" />
                <span>{label}</span>
              </label>
            ))}
          </div>
        </fieldset>
        {/* Honeypot: hidden from people, bots fill it in. */}
        <div aria-hidden className="absolute -left-[9999px]">
          <label>Website <input name="website" tabIndex={-1} autoComplete="off" defaultValue="" /></label>
        </div>
        <Button type="submit" size="lg" className="h-12 w-full gap-2 sm:w-auto sm:justify-self-start sm:px-8">
          <span>Review booking</span>
          <ArrowRight aria-hidden className="size-4" />
        </Button>
      </div>

      {review && (
        <div className="grid gap-5">
          {summary}
          <div className="grid gap-3 rounded-2xl border border-border/80 bg-card p-5 text-sm shadow-panel sm:p-6">
            <div className="flex items-center justify-between gap-2 border-b border-border/70 pb-3">
              <span className="font-medium text-foreground">Contact details</span>
              <button type="button" onClick={() => setReview(null)}
                className="inline-flex items-center gap-1 text-xs font-medium text-primary underline-offset-4 hover:underline">
                <Pencil aria-hidden className="size-3.5" />
                <span>Edit</span>
              </button>
            </div>
            <div className="grid gap-2">
              <span className="inline-flex items-center gap-2 font-medium text-foreground">
                <User aria-hidden className="size-4 text-muted-foreground" />
                <span>{review.name}</span>
              </span>
              <span className="inline-flex items-center gap-2 break-all text-muted-foreground">
                <Mail aria-hidden className="size-4 shrink-0" />
                <span>{review.email}</span>
              </span>
              <span className="inline-flex items-center gap-2 text-muted-foreground">
                <Phone aria-hidden className="size-4 shrink-0" />
                <span>{review.phone}</span>
              </span>
              {review.note && (
                <p className="mt-1 rounded-xl bg-muted/50 p-3 text-xs leading-relaxed whitespace-pre-line text-muted-foreground">
                  &ldquo;{review.note}&rdquo;
                </p>
              )}
            </div>
          </div>
          {policy && (
            <div role="note" className="flex items-start gap-3 rounded-2xl border border-amber-300/80 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-800/60 dark:bg-amber-950/35 dark:text-amber-100">
              <ShieldAlert aria-hidden className="mt-0.5 size-5 shrink-0 text-amber-700 dark:text-amber-400" />
              <div className="grid gap-1">
                <p className="font-semibold">Cancellation policy</p>
                <p className="leading-relaxed opacity-90">{policy}</p>
              </div>
            </div>
          )}
          {/* 1.84: the salon's own terms, agreed to by booking */}
          {terms && (
            <details className="rounded-2xl border border-border/70 bg-muted/40 p-4 text-xs text-muted-foreground">
              <summary className="cursor-pointer font-medium text-foreground">Booking terms</summary>
              <p className="pt-2.5 leading-relaxed whitespace-pre-line">{terms}</p>
            </details>
          )}
          {state?.error && (
            <div role="alert" className="grid gap-2 rounded-2xl border border-destructive/20 bg-destructive/5 p-4 text-sm text-destructive">
              <span>{state.error}</span>
              <span className="flex flex-wrap gap-4 text-xs font-medium">
                <button type="button" className="underline underline-offset-4" onClick={() => setReview(null)}>Edit details</button>
                <Link href={retime} className="underline underline-offset-4">Choose another time</Link>
              </span>
            </div>
          )}
          <Button type="submit" size="lg" disabled={pending} className="h-12 w-full gap-2 sm:w-auto sm:justify-self-start sm:px-8">
            {pending ? <Loader2 aria-hidden className="size-4 animate-spin" /> : <Check aria-hidden className="size-4" />}
            <span>{pending ? "Confirming…" : "Confirm booking"}</span>
          </Button>
          <p className="text-xs leading-relaxed text-muted-foreground">{footnote}</p>
        </div>
      )}
    </form>
  );
}
