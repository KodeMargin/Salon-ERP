"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { ActionForm, type FormState } from "@/components/action-form";

/** Wraps the customer details form so "Save my details" stays disabled until data-storage consent is ticked. */
export function DetailsForm({ action, salonName, children }: {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  salonName: string;
  children: ReactNode;
}) {
  const [consented, setConsented] = useState(false);

  return (
    <ActionForm action={action} submit="Save my details" submitDisabled={!consented}>
      {children}
      {/* Explicit consent required before storing personal & health/allergy data. */}
      <div className="grid gap-2 rounded-xl border bg-muted/40 p-3 text-sm">
        <label className="flex cursor-pointer items-start gap-2.5">
          <input
            type="checkbox"
            name="dataConsent"
            value="yes"
            required
            checked={consented}
            onChange={(e) => setConsented(e.target.checked)}
            className="mt-0.5 size-4 shrink-0 accent-primary"
          />
          <span>
            I agree to <strong>{salonName}</strong> securely storing my personal details, including any allergies or sensitivities I enter, solely to look after my appointments and safety. My details will never be exposed or shared with anyone outside the salon, and I can ask {salonName} to delete them at any time.{" "}
            <Link href="/privacy" target="_blank" className="underline hover:text-foreground">Privacy policy</Link>
          </span>
        </label>
      </div>
      {/* Honeypot: hidden from people, bots fill it in. */}
      <div aria-hidden className="absolute -left-[9999px]">
        <label>Website <input name="website" tabIndex={-1} autoComplete="off" defaultValue="" /></label>
      </div>
      <p className="text-xs text-muted-foreground">
        Appointment confirmations and reminders are sent either way. This link works once.
      </p>
    </ActionForm>
  );
}
