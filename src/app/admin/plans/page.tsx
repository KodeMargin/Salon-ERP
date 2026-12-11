import { ActionForm, Field } from "@/components/action-form";
import { FeatureToggles } from "@/components/feature-toggles";
import { FormDialog } from "@/components/form-dialog";
import { PageHeader, Panel, Tag } from "@/components/page-header";
import { getPlatformSettings, money } from "@/lib/admin";
import { requireAdmin } from "@/lib/auth/server";
import { pool } from "@/lib/db";
import { ALL_FEATURES, isFeature } from "@/lib/features";
import { savePlan } from "./actions";

type Plan = { id: string; name: string; monthly_fee: string; max_staff: number | null; max_bookings_month: number | null; sms_credits: number; is_active: boolean; features: string[]; salons: number };

function PlanFields({ p, currency }: { p?: Plan; currency: string }) {
  const initialFeatures = p ? p.features.filter(isFeature) : ALL_FEATURES;
  return <>
    <Field label="Name" name="name" defaultValue={p?.name} required maxLength={50} />
    <Field label={`Monthly fee (${currency})`} name="monthlyFee" type="number" min={0} step={0.01} defaultValue={p?.monthly_fee ?? 0} required />
    <Field label="Active staff (blank = no limit)" name="maxStaff" type="number" min={1} defaultValue={p?.max_staff ?? ""} />
    <Field label="Bookings a month (blank = no limit)" name="maxBookings" type="number" min={1} defaultValue={p?.max_bookings_month ?? ""} />
    <Field label="SMS credits a month" name="smsCredits" type="number" min={0} defaultValue={p?.sms_credits ?? 0} required />
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" name="isActive" defaultChecked={p?.is_active ?? true} className="size-4 accent-primary" /> Offered (untick to retire it; salons on it keep it)
    </label>
    <div className="grid gap-2 pt-2">
      <h3 className="text-sm font-medium">Included features</h3>
      <FeatureToggles initialEnabled={initialFeatures} compact />
    </div>
  </>;
}

/** 1.06: plans with their fee and limits. Charging stays manual (Billing) until the payment gateway (1.50). */
export default async function PlansPage() {
  await requireAdmin();
  const [{ rows: plans }, s] = await Promise.all([
    pool.query<Plan>(
      `select p.*, (select count(*)::int from tenants t where t.plan_id = p.id) salons from plans p order by p.is_active desc, p.monthly_fee, p.name`),
    getPlatformSettings(),
  ]);
  const cur = s.billing_currency;
  const lim = (n: number | null) => (n === null ? "No limit" : n.toLocaleString("en"));

  return (
    <Panel className="grid gap-6">
      <PageHeader title="Plans" description="Fee and limits per plan. Limits are enforced as salons add staff and take bookings. New salons start on the default plan (Settings).">
        <FormDialog label="New plan" title="New plan"><ActionForm action={savePlan.bind(null, null)} submit="Create plan"><PlanFields currency={cur} /></ActionForm></FormDialog>
      </PageHeader>
      {plans.length === 0 ? <p className="text-sm text-muted-foreground">No plans yet. Salons without a plan have no limits.</p> : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {plans.map((p) => (
            <li key={p.id} className="grid gap-2 rounded-xl bg-muted/50 p-4">
              <div className="flex items-center gap-2">
                <h2 className="mr-auto text-lg font-medium">{p.name}</h2>
                {!p.is_active && <Tag tone="tone-grey">Retired</Tag>}
                {s.default_plan_id === p.id && <Tag tone="tone-sage">Default</Tag>}
              </div>
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 text-sm">
                <dt className="text-muted-foreground">Monthly fee</dt><dd>{money(p.monthly_fee, cur)}</dd>
                <dt className="text-muted-foreground">Active staff</dt><dd>{lim(p.max_staff)}</dd>
                <dt className="text-muted-foreground">Bookings a month</dt><dd>{lim(p.max_bookings_month)}</dd>
                <dt className="text-muted-foreground">SMS credits</dt><dd>{p.sms_credits}</dd>
                <dt className="text-muted-foreground">Features</dt><dd>{p.features.length} of {ALL_FEATURES.length}</dd>
                <dt className="text-muted-foreground">Salons</dt><dd>{p.salons}</dd>
              </dl>
              <FormDialog label="Edit" title={`Edit ${p.name}`} variant="outline" size="sm">
                <ActionForm action={savePlan.bind(null, p.id)} submit="Save"><PlanFields p={p} currency={cur} /></ActionForm>
              </FormDialog>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
