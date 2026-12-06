"use client";

import { Check, Copy, Mail, MessageCircle, MessageSquareText, Share2 } from "lucide-react";
import { useState, useTransition } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { detailsMessage, smsUrl, whatsappUrl } from "@/lib/customer-details";
import { createDetailsLink, emailDetailsLink, type DetailsLinkState } from "./actions";

/**
 * 023: the desk sends the customer a private link to fill in their own profile. The link is shown once, right after it's
 * made (only its hash is stored), with one-tap ways to send it: copy, WhatsApp, SMS, the device's share sheet, or email.
 */
export function DetailsLink({ customerId, name, phone, email, salon, status }: {
  customerId: string;
  name: string;
  phone: string | null;
  email: string | null;
  salon: string;
  status: string | null; // "Filled in by the customer on …", "Link made on …, not filled in yet", …
}) {
  const [state, setState] = useState<DetailsLinkState>({});
  const [pending, start] = useTransition();
  const [copied, setCopied] = useState(false);
  // Only read once a link exists, which is always after hydration, so the server never renders it.
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  const make = (viaEmail: boolean) => start(async () => {
    setCopied(false);
    setState(await createDetailsLink(customerId, viaEmail));
  });
  const emailIt = (link: string) => start(async () => {
    const r = await emailDetailsLink(customerId, link);
    setState({ link, ...r });
  });
  const text = state.link ? detailsMessage(name, salon, state.link) : "";
  const copy = async () => {
    if (!state.link) return;
    await navigator.clipboard.writeText(state.link).then(() => setCopied(true), () => setCopied(false));
  };

  return (
    <section className="grid gap-3 rounded-xl bg-muted/50 p-3">
      <div className="grid gap-1">
        <h2 className="font-medium">Ask {name.split(/\s+/)[0]} to fill in their details</h2>
        <p className="text-sm text-muted-foreground">
          Send a private link. They fill in their contact details, birthday, preferences, allergies and marketing consent on
          their own phone, and it updates this profile.
        </p>
        {status && <p className="text-sm">{status}</p>}
      </div>

      {!state.link ? (
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={() => make(false)} disabled={pending}>{pending ? "Please wait…" : "Create link"}</Button>
          {email && (
            <Button type="button" variant="outline" onClick={() => make(true)} disabled={pending}><Mail /> Email the link</Button>
          )}
        </div>
      ) : (
        <div className="grid gap-2">
          <div className="flex gap-2">
            <Input readOnly value={state.link} aria-label="Link to the details form" onFocus={(e) => e.currentTarget.select()} className="h-9 font-mono text-xs" />
            <Button type="button" variant="outline" size="lg" onClick={copy}>{copied ? <><Check /> Copied</> : <><Copy /> Copy</>}</Button>
          </div>
          <div className="flex flex-wrap gap-2">
            <a href={whatsappUrl(phone, text)} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "outline" })}>
              <MessageCircle /> WhatsApp
            </a>
            <a href={smsUrl(phone, text)} className={buttonVariants({ variant: "outline" })}><MessageSquareText /> SMS</a>
            {canShare && (
              <Button type="button" variant="outline" onClick={() => navigator.share({ text }).catch(() => {})}><Share2 /> Share</Button>
            )}
            {email && (
              <Button type="button" variant="outline" onClick={() => emailIt(state.link!)} disabled={pending}><Mail /> {pending ? "Sending…" : "Email it"}</Button>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            The link works once and expires in 30 days. Making a new link stops this one working.{" "}
            <button type="button" className="underline hover:text-foreground" onClick={() => make(false)} disabled={pending}>Make a new link</button>
          </p>
        </div>
      )}
      {state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
      {state.ok && <p role="status" className="text-sm text-muted-foreground">{state.ok}</p>}
    </section>
  );
}
