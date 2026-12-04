import Link from "next/link";
import { FormDialog } from "@/components/form-dialog";
import { PageHeader, Panel } from "@/components/page-header";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getPlatformSettings, money, platformToday } from "@/lib/admin";
import { requireAdmin } from "@/lib/auth/server";
import { addDaysIso, BILLING_LABEL, BILLING_TONE, billingState, type BillingState } from "@/lib/billing";
import { pool } from "@/lib/db";
import { formatDate } from "@/lib/format";
import { PaymentForm } from "./payment-form";

const URGENCY: BillingState[] = ["overdue", "trial_ended", "due_soon", "trial", "paid", "no_fee", "paused", "cancelled"];

/** Manual billing (spec 3.11): what each salon pays, who is overdue, and the payment ledger. */
export default async function BillingPage() {
  await requireAdmin();
  const settings = await getPlatformSettings();
  const cur = settings.billing_currency;
  const today = platformToday();
  const [{ rows: salons }, { rows: payments }, { rows: [k] }] = await Promise.all([
    pool.query<{ id: string; name: string; slug: string; status: string; monthly_fee: string; paid_until: string | null; trial_ends_on: string | null; last_paid: string | null }>(
      `select t.id, t.name, t.slug, t.subscription_status status, t.monthly_fee,
              to_char(t.paid_until, 'YYYY-MM-DD') paid_until, to_char(t.trial_ends_on, 'YYYY-MM-DD') trial_ends_on,
              (select max(paid_on)::text from platform_payments p where p.tenant_id = t.id) last_paid
         from tenants t order by t.name`),
    pool.query(
      `select p.id, p.paid_on::text paid_on, p.kind, p.amount, p.months, p.method, p.reference, t.id tenant_id, t.name salon,
              u.email recorded_by
         from platform_payments p join tenants t on t.id = p.tenant_id left join neon_auth."user" u on u.id = p.recorded_by
        order by p.paid_on desc, p.created_at desc limit 50`),
    pool.query(
      `select coalesce(sum(amount) filter (where paid_on >= date_trunc('month', current_date)), 0) this_month,
              coalesce(sum(amount) filter (where paid_on >= current_date - 365), 0) last_year
         from platform_payments`),
  ]);
  const rows = salons
    .map((s) => ({ ...s, state: billingState({ status: s.status, paidUntil: s.paid_until, trialEndsOn: s.trial_ends_on, monthlyFee: Number(s.monthly_fee) }, today) }))
    .sort((a, b) => URGENCY.indexOf(a.state) - URGENCY.indexOf(b.state) || a.name.localeCompare(b.name));
  const mrr = salons.filter((s) => s.status === "active").reduce((n, s) => n + Number(s.monthly_fee), 0);
  const overdue = rows.filter((s) => s.state === "overdue").length;
  const trialsEnding = rows.filter((s) => s.state === "trial" && s.trial_ends_on && s.trial_ends_on <= addDaysIso(today, 7)).length;

  const tiles = [
    { label: "Monthly recurring revenue", value: money(mrr, cur), tone: "bg-indigo-50 text-indigo-950" },
    { label: "Collected this month", value: money(k.this_month, cur), tone: "bg-lime-50 text-lime-950" },
    { label: "Overdue salons", value: overdue, tone: overdue ? "bg-red-50 text-red-950" : "bg-card" },
    { label: "Trials ending in 7 days", value: trialsEnding, tone: "bg-orange-50 text-orange-950" },
  ];

  return (
    <div className="grid gap-4">
      <dl className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {tiles.map((t) => (
          <div key={t.label} className={`rounded-3xl p-5 ${t.tone}`}>
            <dt className="text-sm opacity-70">{t.label}</dt>
            <dd className="pt-1 text-3xl font-semibold">{t.value}</dd>
          </div>
        ))}
      </dl>

      <Panel className="grid gap-4">
        <PageHeader title="Salon billing" description={`Billing is manual: record payments as they arrive. Collected in the last 12 months: ${money(k.last_year, cur)}.`}>
          <FormDialog label="Record payment" title="Record a payment">
            <PaymentForm salons={salons} currency={cur} />
          </FormDialog>
        </PageHeader>
        {rows.length === 0 ? <p className="rounded-2xl bg-muted p-6 text-center text-muted-foreground">No salons yet.</p> : (
          <Table>
            <TableHeader>
              <TableRow><TableHead>Salon</TableHead><TableHead>State</TableHead><TableHead className="text-right">Monthly fee</TableHead><TableHead>Paid until</TableHead><TableHead>Trial ends</TableHead><TableHead>Last payment</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((s) => (
                <TableRow key={s.id}>
                  <TableCell><Link href={`/admin/tenants/${s.id}`} className="font-medium hover:underline">{s.name}</Link></TableCell>
                  <TableCell><span className={`rounded-full px-2 py-0.5 text-xs font-medium ${BILLING_TONE[s.state]}`}>{BILLING_LABEL[s.state]}</span></TableCell>
                  <TableCell className="text-right">{money(s.monthly_fee, cur)}</TableCell>
                  <TableCell>{s.paid_until ? formatDate(s.paid_until) : "—"}</TableCell>
                  <TableCell>{s.trial_ends_on ? formatDate(s.trial_ends_on) : "—"}</TableCell>
                  <TableCell className="text-muted-foreground">{s.last_paid ? formatDate(s.last_paid) : "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Panel>

      <Panel className="grid gap-4">
        <PageHeader title="Payments received" description="The latest 50." />
        {payments.length === 0 ? <p className="rounded-2xl bg-muted p-6 text-center text-muted-foreground">No payments recorded yet.</p> : (
          <Table>
            <TableHeader>
              <TableRow><TableHead>Paid on</TableHead><TableHead>Salon</TableHead><TableHead>For</TableHead><TableHead className="text-right">Amount</TableHead><TableHead>Method</TableHead><TableHead>Reference</TableHead><TableHead>Recorded by</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {payments.map((p) => (
                <TableRow key={p.id}>
                  <TableCell>{formatDate(p.paid_on)}</TableCell>
                  <TableCell><Link href={`/admin/tenants/${p.tenant_id}`} className="hover:underline">{p.salon}</Link></TableCell>
                  <TableCell className="capitalize">{p.kind}{p.kind === "subscription" && ` · ${p.months} mo`}</TableCell>
                  <TableCell className="text-right font-medium">{money(p.amount, cur)}</TableCell>
                  <TableCell className="capitalize">{p.method}</TableCell>
                  <TableCell className="text-muted-foreground">{p.reference ?? "—"}</TableCell>
                  <TableCell className="text-muted-foreground">{p.recorded_by ?? "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Panel>
    </div>
  );
}
