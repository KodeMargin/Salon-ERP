"use client";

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
export function ConfirmForm({ action, countries, defaultCountry, heading, salon, summary, terms, footnote, retime }: {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  countries: { value: string; label: string }[];
  defaultCountry: string;
  heading: string; // the h1 classes
  salon: string;
  summary: ReactNode; // the booking, server-rendered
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
      <h1 className={heading}>{review ? "Check and confirm" : "Your details"}</h1>
      <div hidden={!!review} className="grid gap-4">
        <Field label="Full name" name="name" autoComplete="name" required maxLength={100} />
        <Field label="Email" name="email" type="email" autoComplete="email" required maxLength={200} />
        <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-2">
          <SelectField label="Country code" name="phoneCountry" options={countries} defaultValue={defaultCountry} />
          <Field label="Phone" name="phone" type="tel" autoComplete="tel-national" required maxLength={30} />
        </div>
        <details className="group">
          <summary className="cursor-pointer list-none text-sm font-medium text-muted-foreground hover:text-foreground">+ Add a note for the salon</summary>
          <div className="grid gap-2 pt-3">
            <Label htmlFor="note" className="sr-only">Note for the salon</Label>
            <Textarea id="note" name="note" rows={3} maxLength={500} placeholder="Anything they should know, e.g. allergies or the look you want" />
          </div>
        </details>
        {/* 1.41: optional marketing opt-in per channel; the booking itself never depends on it. */}
        <fieldset className="grid gap-2 text-sm">
          <legend className="mb-2 text-muted-foreground">Send me news and offers from {salon} by (optional)</legend>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {[["email", "Email"], ["sms", "SMS"], ["whatsapp", "WhatsApp"]].map(([v, label]) => (
              <label key={v} className="flex items-center gap-2">
                <input type="checkbox" name="consent" value={v} className="size-4 accent-primary" /> {label}
              </label>
            ))}
          </div>
        </fieldset>
        {/* Honeypot: hidden from people, bots fill it in. */}
        <div aria-hidden className="absolute -left-[9999px]">
          <label>Website <input name="website" tabIndex={-1} autoComplete="off" defaultValue="" /></label>
        </div>
        <Button type="submit" size="lg" className="h-11 w-full sm:w-auto sm:justify-self-start sm:px-8">Review booking</Button>
      </div>

      {review && (
        <div className="grid gap-5">
          {summary}
          <div className="grid gap-1 rounded-2xl border p-4 text-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium">Your details</span>
              <button type="button" className="text-muted-foreground underline hover:text-foreground" onClick={() => setReview(null)}>Edit</button>
            </div>
            <span>{review.name}</span>
            <span className="text-muted-foreground">{review.email}</span>
            <span className="text-muted-foreground">{review.phone}</span>
            {review.note && <span className="pt-1 whitespace-pre-line text-muted-foreground">“{review.note}”</span>}
          </div>
          {/* 1.84: the salon's own terms, agreed to by booking */}
          {terms && (
            <details className="rounded-xl bg-muted/50 p-3 text-xs text-muted-foreground">
              <summary className="cursor-pointer font-medium text-foreground">Booking terms</summary>
              <p className="pt-2 whitespace-pre-line">{terms}</p>
            </details>
          )}
          {state?.error && (
            <div role="alert" className="grid gap-2 rounded-xl bg-destructive/5 p-3 text-sm text-destructive">
              {state.error}
              <span className="flex gap-3">
                <button type="button" className="underline" onClick={() => setReview(null)}>Edit details</button>
                <Link href={retime} className="underline">Choose another time</Link>
              </span>
            </div>
          )}
          <Button type="submit" size="lg" disabled={pending} className="h-11 w-full sm:w-auto sm:justify-self-start sm:px-8">
            {pending ? "Booking…" : "Confirm booking"}
          </Button>
          <p className="text-xs text-muted-foreground">{footnote}</p>
        </div>
      )}
    </form>
  );
}
