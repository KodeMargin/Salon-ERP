import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { parsePhoneNumberFromString } from "libphonenumber-js";
import { Field, SelectField } from "@/components/action-form";
import { buttonVariants } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { countryOptions } from "@/lib/country";
import { GENDERS, MARKETING_CHANNELS, SOURCE_LABEL, SOURCES } from "@/lib/customer-details";
import { hasPublicFeature } from "../../../data";
import { Narrow } from "../../../view";
import { submitDetails } from "./actions";
import { DetailsForm } from "./details-form";
import { loadDetailsForm } from "./find-details";

// The token is in the URL: keep it out of search engines.
export const metadata: Metadata = { robots: { index: false, follow: false } };

const H1 = "font-heading text-3xl font-medium tracking-tight md:text-4xl";

/** 023: the customer fills in their own profile from the private link the salon sent them. */
export default async function DetailsPage({ params, searchParams }: PageProps<"/[slug]/details/[token]">) {
  const { slug, token } = await params;
  const done = (await searchParams).done === "1";
  const data = await loadDetailsForm(slug, token);
  if (!data) notFound();

  const { t, c, staff, consents } = data;
  if (done) {
    return (
      <Narrow>
        <div className="grid gap-4 text-center">
          <h1 className={H1}>Thank you!</h1>
          <p>{t.name} has your details now. If anything changes, just let them know.</p>
          {hasPublicFeature(t, "online_booking") && (
            <p><Link href={`/${slug}/book`} className={buttonVariants({ size: "lg" })}>Book an appointment</Link></p>
          )}
        </div>
      </Narrow>
    );
  }
  if (!c) {
    return (
      <Narrow>
        <p className="py-8 text-center">This link is no longer valid: it was already used, replaced by a newer one or has expired. Ask {t.name} to send you a new one.</p>
      </Narrow>
    );
  }

  const parsed = c.phone ? parsePhoneNumberFromString(c.phone) : undefined;
  const salonCountry = t.phone ? parsePhoneNumberFromString(t.phone)?.country ?? "" : "";
  const choose = { value: "", label: "Choose one" };
  const first = c.name.trim().split(/\s+/)[0];
  const area = "font-normal";

  return (
    <Narrow>
      <div className="grid gap-6">
        <div className="grid gap-2">
          <h1 className={H1}>Your details</h1>
          <p className="text-muted-foreground">
            Hi {first}, {t.name} asked you to check and fill in your details. It takes a minute. Only the salon sees them.
          </p>
        </div>
        <DetailsForm action={submitDetails.bind(null, slug, token)} salonName={t.name}>
          <Field label="Full name" name="name" autoComplete="name" required maxLength={100} defaultValue={c.name} />
          <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-2">
            <SelectField label="Country code" name="phoneCountry" options={countryOptions} defaultValue={parsed?.country ?? salonCountry} />
            <Field label="Mobile number" name="phone" type="tel" autoComplete="tel-national" maxLength={30} defaultValue={parsed?.formatNational() ?? ""} />
          </div>
          <Field label="Email" name="email" type="email" autoComplete="email" maxLength={200} defaultValue={c.email ?? ""} />
          <Field label="Birthday (optional)" name="birthday" type="date" autoComplete="bday" min="1900-01-01" max={new Date().toISOString().slice(0, 10)} defaultValue={c.bday ?? ""} />
          <SelectField label="Gender (optional)" name="gender" options={[choose, ...GENDERS.map((g) => ({ value: g, label: g }))]} defaultValue={GENDERS.includes(c.gender ?? "") ? c.gender! : ""} />
          <SelectField label="How did you hear about us? (optional)" name="source" defaultValue={SOURCES.includes(c.source ?? "") ? c.source! : ""}
            options={[choose, ...SOURCES.map((s) => ({ value: s, label: SOURCE_LABEL[s] ?? s }))]} />
          {staff.length > 0 && (
            <SelectField label="Favourite stylist (optional)" name="preferredStaff" defaultValue={staff.some((s) => s.id === c.preferred_staff_id) ? c.preferred_staff_id! : ""}
              options={[{ value: "", label: "No preference" }, ...staff.map((s) => ({ value: s.id, label: s.name }))]} />
          )}
          <Field label="Favourite drink while you wait (optional)" name="drink" maxLength={100} defaultValue={c.drink ?? ""} placeholder="Tea, no sugar" />
          <div className="grid gap-2">
            <Label htmlFor="allergies">Allergies (optional)</Label>
            <Textarea id="allergies" name="allergies" rows={2} maxLength={300} defaultValue={c.allergies ?? ""} placeholder="e.g. hair dye (PPD), latex, nuts" className={area} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="sensitivities">Sensitive skin or scalp, or anything else we should know (optional)</Label>
            <Textarea id="sensitivities" name="sensitivities" rows={2} maxLength={500} defaultValue={c.sensitivities ?? ""} placeholder="e.g. sensitive scalp, no hot water" className={area} />
          </div>
          {/* 1.41: optional marketing opt-in per channel. Unticking one withdraws it. */}
          <fieldset className="grid gap-2 text-sm">
            <legend className="mb-2 text-muted-foreground">Send me news and offers from {t.name} by (optional)</legend>
            <div className="flex flex-wrap gap-x-5 gap-y-2">
              {MARKETING_CHANNELS.map(([v, label]) => (
                <label key={v} className="flex items-center gap-2">
                  <input type="checkbox" name="consent" value={v} defaultChecked={consents.includes(v)} className="size-4 accent-primary" /> {label}
                </label>
              ))}
            </div>
          </fieldset>
        </DetailsForm>
      </div>
    </Narrow>
  );
}
