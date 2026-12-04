import { ActionForm, Field, SelectField } from "@/components/action-form";
import { PageHeader, Panel } from "@/components/page-header";
import { getPlatformSettings } from "@/lib/admin";
import { requireAdmin } from "@/lib/auth/server";
import { saveSettings } from "./actions";

const tzOptions = Intl.supportedValuesOf("timeZone").map((z) => ({ value: z, label: z.replaceAll("_", " ") }));
const currencyOptions = Intl.supportedValuesOf("currency").map((c) => ({ value: c, label: c }));

/** Platform-wide defaults: what a new salon starts with, and how the platform bills. */
export default async function SettingsPage() {
  await requireAdmin();
  const s = await getPlatformSettings();

  return (
    <Panel className="grid gap-6">
      <PageHeader title="Settings" description="Platform-wide defaults. Changing them never touches existing salons." />
      <ActionForm action={saveSettings} submit="Save settings">
        <h2 className="text-sm font-semibold">Platform</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Platform name" name="platformName" defaultValue={s.platform_name} required maxLength={60} />
          <Field label="Support email" name="supportEmail" type="email" defaultValue={s.support_email ?? ""} maxLength={200} />
        </div>

        <h2 className="pt-2 text-sm font-semibold">Billing</h2>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <SelectField label="Billing currency" name="billingCurrency" options={currencyOptions} defaultValue={s.billing_currency} />
          <Field label="Free trial (days)" name="trialDays" type="number" min={0} max={365} defaultValue={s.trial_days} required />
          <Field label="Default monthly fee" name="defaultMonthlyFee" type="number" inputMode="decimal" min={0} step={0.01} defaultValue={s.default_monthly_fee} required />
          <Field label="Default setup fee" name="defaultSetupFee" type="number" inputMode="decimal" min={0} step={0.01} defaultValue={s.default_setup_fee} required />
        </div>

        <h2 className="pt-2 text-sm font-semibold">New salons start with</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField label="Time zone" name="defaultTimezone" options={tzOptions} defaultValue={s.default_timezone} />
          <SelectField label="Currency" name="defaultCurrency" options={currencyOptions} defaultValue={s.default_currency} />
        </div>
      </ActionForm>
    </Panel>
  );
}
