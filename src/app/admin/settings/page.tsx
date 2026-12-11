import { tzOptions } from "@/lib/format";
import { ActionForm, Field, SelectField } from "@/components/action-form";
import { FeatureTogglesForm } from "@/components/feature-toggles";
import { PageHeader, Panel } from "@/components/page-header";
import { getPlatformSettings } from "@/lib/admin";
import { requireAdmin } from "@/lib/auth/server";
import { pool } from "@/lib/db";
import { ALL_FEATURES } from "@/lib/features";
import { savePlatformFeatures, saveSettings } from "./actions";

const currencyOptions = Intl.supportedValuesOf("currency").map((c) => ({ value: c, label: c }));

/** Platform-wide defaults: what a new salon starts with, and how the platform bills. */
export default async function SettingsPage() {
  await requireAdmin();
  const [s, { rows: plans }] = await Promise.all([getPlatformSettings(), pool.query("select id, name from plans where is_active order by monthly_fee, name")]);
  const globalDisabled = new Set(s.disabled_features ?? []);
  const globalEnabled = ALL_FEATURES.filter((f) => !globalDisabled.has(f));

  return (
    <div className="grid gap-4">
    <Panel className="grid gap-6">
      <PageHeader title="Settings" description="Platform-wide defaults. Changing them never touches existing salons." />
      <ActionForm action={saveSettings} submit="Save settings">
        <h2 className="text-sm font-medium">Platform</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Platform name" name="platformName" defaultValue={s.platform_name} required maxLength={60} />
          <Field label="Support email" name="supportEmail" type="email" defaultValue={s.support_email ?? ""} maxLength={200} />
          <Field label="Help centre link (shown in the salon app)" name="helpUrl" type="url" placeholder="https://help.example.com" defaultValue={s.help_url ?? ""} />
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="signupOpen" defaultChecked={s.signup_open} className="size-4 accent-primary" />
          Anyone can start a salon on a free trial at /signup
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="require2fa" defaultChecked={s.require_2fa} className="size-4 accent-primary" />
          Salon owners and platform admins must use two-factor sign-in
        </label>

        <h2 className="pt-2 text-sm font-medium">Billing</h2>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <SelectField label="Billing currency" name="billingCurrency" options={currencyOptions} defaultValue={s.billing_currency} />
          <Field label="Free trial (days)" name="trialDays" type="number" min={0} max={365} defaultValue={s.trial_days} required />
          <Field label="Default monthly fee" name="defaultMonthlyFee" type="number" inputMode="decimal" min={0} step={0.01} defaultValue={s.default_monthly_fee} required />
          <Field label="Default setup fee" name="defaultSetupFee" type="number" inputMode="decimal" min={0} step={0.01} defaultValue={s.default_setup_fee} required />
        </div>

        <h2 className="pt-2 text-sm font-medium">New salons start with</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField label="Time zone" name="defaultTimezone" options={tzOptions()} defaultValue={s.default_timezone} />
          <SelectField label="Currency" name="defaultCurrency" options={currencyOptions} defaultValue={s.default_currency} />
          <SelectField label="Plan" name="defaultPlanId" defaultValue={s.default_plan_id ?? ""}
            options={[{ value: "", label: "No plan (no limits)" }, ...plans.map((p) => ({ value: p.id, label: p.name }))]} />
        </div>
      </ActionForm>
    </Panel>

    <Panel className="grid gap-4">
      <PageHeader
        title="Global feature switches"
        description="Unchecking a feature here disables it immediately across every salon on the platform, overriding plans and salon settings. Data is preserved."
      />
      <FeatureTogglesForm action={savePlatformFeatures} submit="Save global features" initialEnabled={globalEnabled} />
    </Panel>
    </div>
  );
}
