import { ActionForm, Field, SelectField } from "@/components/action-form";
import { getPlatformSettings } from "@/lib/admin";
import { createTenant } from "../../actions";

const tzOptions = Intl.supportedValuesOf("timeZone").map((z) => ({ value: z, label: z.replaceAll("_", " ") }));
const currencyOptions = Intl.supportedValuesOf("currency").map((c) => ({ value: c, label: c }));

export const NEW_SALON_HELP = "Creates an empty salon on a free trial, with the default fees from Settings. For a full preview (services, staff, demo bookings) use npm run create-tenant.";

/** FR-03: shared by the full page and the modal. Time zone and currency default to the platform settings. */
export async function NewSalonForm() {
  const settings = await getPlatformSettings();
  return (
    <ActionForm action={createTenant} submit="Create salon">
      <Field label="Name" name="name" required maxLength={100} />
      <Field label="Slug (booking page address)" name="slug" required pattern="[a-z0-9\-]{3,40}" placeholder="glamstudio" />
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField label="Time zone" name="timezone" options={tzOptions} defaultValue={settings.default_timezone} />
        <SelectField label="Currency" name="currency" options={currencyOptions} defaultValue={settings.default_currency} />
      </div>
      <Field label="Owner email (optional, sends an invite)" name="ownerEmail" type="email" />
    </ActionForm>
  );
}
