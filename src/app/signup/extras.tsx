"use client";

import { useState } from "react";
import { Field } from "@/components/action-form";

const slugify = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);

/** Salon name with its booking link filled in from it (editable), the browser's time zone, and the honeypot. */
export function SignupExtras() {
  const [salon, setSalon] = useState(""), [slug, setSlug] = useState(""), [edited, setEdited] = useState(false);
  return <>
    <Field label="Salon name" name="salon" required maxLength={100} value={salon}
      onChange={(e) => { setSalon(e.target.value); if (!edited) setSlug(slugify(e.target.value)); }} />
    <Field label="Booking link: yoursite/…" name="slug" required pattern="[a-z0-9-]{3,40}" value={slug}
      onChange={(e) => { setSlug(e.target.value.toLowerCase()); setEdited(true); }} />
    {/* the browser's zone, set once mounted (the server can't know it) */}
    <input type="hidden" name="timezone" ref={(el) => { if (el) el.value = Intl.DateTimeFormat().resolvedOptions().timeZone; }} />
    <div aria-hidden className="absolute -left-[9999px]"><label>Website <input name="website" tabIndex={-1} autoComplete="off" defaultValue="" /></label></div>
  </>;
}
