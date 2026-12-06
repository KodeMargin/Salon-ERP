import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ActionForm, Field, SelectField } from "@/components/action-form";
import { PageHeader, Panel, Tag } from "@/components/page-header";
import { requirePermission } from "@/lib/auth/server";
import { withUser } from "@/lib/db";
import { PAYMENT_METHOD, receiptHtml } from "@/lib/email";
import { formatDateTime, formatPrice } from "@/lib/format";
import { emailReceipt, refundSale, takePayment } from "../actions";
import { loadSale, SALE_STATUS, SALE_TONE, toReceipt } from "../data";
import { PrintButton } from "./print-button";

// 1.49: printing this page prints only the receipt, sized for an 80 mm till printer. Only this page carries the rule.
const PRINT = `@media print {
  @page { size: 80mm auto; margin: 4mm; }
  body * { visibility: hidden; }
  #receipt, #receipt * { visibility: visible; }
  #receipt { position: absolute; left: 0; top: 0; width: 72mm; border: 0; padding: 0; }
}`;

const payMethods = Object.entries(PAYMENT_METHOD).map(([value, label]) => ({ value, label }));
const refundMethods = payMethods.filter((m) => m.value !== "gift_card");

/** One sale: the invoice (1.51) as the customer sees it, and what can still happen to it (1.48, 1.49, 1.53). */
export default async function SalePage({ params, searchParams }: PageProps<"/app/pos/sales/[id]">) {
  const { user, tenant, can } = await requirePermission("sales:view");
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const s = await withUser(user.id, (c) => loadSale(c, tenant.id, id));
  if (!s) notFound();
  const sp = await searchParams;
  const change = z.string().regex(/^\d+\.\d{2}$/).safeParse(sp.change).data;
  const money = (v: string | number) => formatPrice(v, tenant.currency);
  const live = s.status === "paid" || s.status === "part_paid";
  const owed = Number(s.owed);
  const open = s.lines.filter((l: { refund_id: string | null }) => !l.refund_id);

  return (
    <Panel className="grid gap-6">
      <style>{PRINT}</style>
      <PageHeader title={`Invoice ${s.number}`} back={{ href: "/app/pos/sales", label: "Sales" }} description={
        <span className="flex flex-wrap items-center gap-x-3">
          <Tag tone={SALE_TONE[s.status]}>{SALE_STATUS[s.status]}</Tag>
          {formatDateTime(s.created_at, tenant.timezone)}
          {s.customer_id && <Link href={`/app/customers/${s.customer_id}`} className="hover:underline">{s.customer}</Link>}
        </span>
      }>
        <PrintButton auto={sp.print === "1"} />
      </PageHeader>
      {change && <p role="status" className="rounded-xl bg-amber-100 px-4 py-3 text-amber-950">Give {money(change)} change.</p>}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        {/* The same markup the customer gets by email. */}
        <div id="receipt" className="rounded-xl bg-white p-4 shadow-panel" dangerouslySetInnerHTML={{ __html: receiptHtml(toReceipt(s)) }} />

        <div className="grid gap-6">
          {live && owed > 0 && can("sales:create") && (
            <section className="grid gap-2">
              <h2 className="font-medium">Take a payment · {money(owed)} owed</h2>
              <ActionForm action={takePayment.bind(null, s.id)} submit="Take payment">
                <div className="grid grid-cols-2 gap-2">
                  <SelectField label="Method" name="method" options={payMethods} />
                  <Field label="Amount (cash: what they hand over)" name="amount" inputMode="decimal" defaultValue={Number(s.owed).toFixed(2)} required />
                </div>
                <Field label="Gift card code (gift card only)" name="code" className="font-mono uppercase" maxLength={20} />
              </ActionForm>
            </section>
          )}

          <section className="grid gap-2">
            <h2 className="font-medium">Email the receipt</h2>
            <ActionForm action={emailReceipt.bind(null, s.id)} submit="Send receipt" variant="outline">
              <Field label="Email" name="email" type="email" defaultValue={s.customer_email ?? ""} required />
            </ActionForm>
          </section>

          {s.refunds.length > 0 && (
            <section className="grid gap-1 text-sm">
              <h2 className="font-medium">Refunds</h2>
              {s.refunds.map((r: { kind: string; amount: string; method: string | null; reason: string; created_at: Date }, i: number) => (
                <p key={i}>
                  {r.kind === "void" ? "Voided" : "Refunded"} {formatDateTime(r.created_at, tenant.timezone)}
                  {Number(r.amount) > 0 && ` · ${money(r.amount)} paid back${r.method ? ` (${PAYMENT_METHOD[r.method]})` : ""}`}
                  <span className="block text-muted-foreground">{r.reason}</span>
                </p>
              ))}
            </section>
          )}

          {live && can("sales:refund") && (
            <section className="grid gap-4 rounded-xl bg-muted/50 p-4">
              <h2 className="font-medium">Refund or void</h2>
              {s.day_open && open.length === s.lines.length && (
                <ActionForm action={refundSale.bind(null, s.id)} submit="Void sale" variant="destructive">
                  <input type="hidden" name="kind" value="void" />
                  <p className="text-sm text-muted-foreground">For a mistake, on the day: the whole sale is cancelled and every payment goes back the way it came.</p>
                  <Field label="Reason" name="reason" required maxLength={300} />
                </ActionForm>
              )}
              <ActionForm action={refundSale.bind(null, s.id)} submit="Refund">
                <input type="hidden" name="kind" value="refund" />
                <fieldset className="grid gap-1 text-sm">
                  <legend className="mb-1 font-medium">What to refund</legend>
                  {open.map((l: { id: string; name: string; total: string; staff: string | null }) => (
                    <label key={l.id} className="flex items-center gap-2">
                      <input type="checkbox" name="line" value={l.id} className="size-4 accent-primary" />
                      {l.name}{l.staff && ` · ${l.staff}`} <span className="ml-auto tabular-nums">{money(l.total)}</span>
                    </label>
                  ))}
                </fieldset>
                <SelectField label="Pay back by" name="method" options={refundMethods} />
                <Field label="Reason" name="reason" required maxLength={300} />
                <p className="text-xs text-muted-foreground">Only what was paid beyond what&apos;s still owed is paid back. Tips stay with the stylist.</p>
              </ActionForm>
            </section>
          )}
        </div>
      </div>
    </Panel>
  );
}
