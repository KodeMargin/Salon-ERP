import { parsePhoneNumberFromString } from "libphonenumber-js";
import { ActionForm, Field, SelectField } from "@/components/action-form";
import { countryOptions, formatPhone } from "@/lib/country";
import { tzOptions } from "@/lib/format";
import { saveBasics } from "./actions";

const currencyNames = new Intl.DisplayNames(["en"], { type: "currency" });
const currencyOptions = Intl.supportedValuesOf("currency").map((c) => ({ value: c, label: `${c} - ${currencyNames.of(c)}` }));

export type Basics = { name: string; email: string | null; phone: string | null; address: string | null; timezone: string; currency: string };

/** The salon details every salon needs (first-login setup and the wizard's first step). */
export function DetailsForm({ t, submit = "Save" }: { t: Basics; submit?: string }) {
  return (
    <ActionForm action={saveBasics} submit={submit} allowUnchanged>
      <Field label="Salon name" name="name" defaultValue={t.name} required maxLength={100} />
      <Field label="Email (customers reply to this)" name="email" type="email" defaultValue={t.email ?? ""} required />
      <div data-field className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-2">
        <SelectField label="Country code" name="phoneCountry" options={countryOptions} defaultValue={t.phone ? parsePhoneNumberFromString(t.phone)?.country ?? "" : ""} />
        <Field label="Phone" name="phone" type="tel" autoComplete="tel" defaultValue={t.phone ? formatPhone(t.phone) : ""} required />
      </div>
      <Field label="Address" name="address" defaultValue={t.address ?? ""} required maxLength={300} />
      <SelectField label="Time zone" name="timezone" options={tzOptions(t.timezone)} defaultValue={t.timezone} />
      <SelectField label="Currency" name="currency" options={currencyOptions} defaultValue={t.currency.trim()} />
    </ActionForm>
  );
}
