import { ActionForm, Field, SelectField } from "@/components/action-form";
import { recordPayment } from "../actions";

const KINDS = [{ value: "subscription", label: "Subscription" }, { value: "setup", label: "Setup fee" }, { value: "other", label: "Other" }];
const METHODS = [{ value: "bank", label: "Bank transfer" }, { value: "card", label: "Card" }, { value: "cash", label: "Cash" }, { value: "other", label: "Other" }];
const MONTHS = [1, 3, 6, 12].map((m) => ({ value: String(m), label: `${m} month${m > 1 ? "s" : ""}` }));

/** Money received from a salon. Used from Billing (any salon) and a salon's page (that salon). */
export function PaymentForm({ salons, tenantId, currency, monthlyFee }: {
  salons?: { id: string; name: string }[];
  tenantId?: string;
  currency: string;
  monthlyFee?: string;
}) {
  return (
    <ActionForm action={recordPayment} submit="Record payment" allowUnchanged>
      {tenantId ? <input type="hidden" name="tenantId" value={tenantId} />
        : <SelectField label="Salon" name="tenantId" options={(salons ?? []).map((s) => ({ value: s.id, label: s.name }))} />}
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField label="For" name="kind" options={KINDS} />
        <SelectField label="Covers (subscription only)" name="months" options={MONTHS} />
        <Field label={`Amount (${currency})`} name="amount" type="number" inputMode="decimal" min={0.01} step={0.01} defaultValue={monthlyFee && Number(monthlyFee) > 0 ? monthlyFee : undefined} required />
        <Field label="Paid on" name="paidOn" type="date" defaultValue={new Date().toISOString().slice(0, 10)} required />
        <SelectField label="Method" name="method" options={METHODS} />
        <Field label="Reference (optional)" name="reference" maxLength={100} placeholder="Bank ref, receipt no." />
      </div>
      <Field label="Note (optional)" name="note" maxLength={500} />
      <p className="text-xs text-muted-foreground">A subscription payment extends “paid until” and moves a trial or paused salon to active.</p>
    </ActionForm>
  );
}
