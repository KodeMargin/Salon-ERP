import { ActionForm, Field, SelectField } from "@/components/action-form";
import { FormDialog } from "@/components/form-dialog";
import { PageHeader, Panel } from "@/components/page-header";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireFeaturePermission } from "@/lib/auth/server";
import { withUser } from "@/lib/db";
import { PAYMENT_METHOD } from "@/lib/email";
import { formatDateTime, formatPrice } from "@/lib/format";
import Link from "next/link";
import { waitingToPay } from "../data";
import { closeDrawer, moveCash, openDrawer } from "./actions";

type Takings = { method: string; amount: string }[] | null;

/**
 * 1.52 cash drawer: open with a float, cash in and out with reasons, count and close. Each closed drawer is a Z report
 * (1.77): takings by payment method while it was open, and what the count was over or short.
 */
export default async function CashPage() {
  const { user, tenant } = await requireFeaturePermission("cash_drawer", "cash:close");
  const { open, moves, history, waiting } = await withUser(user.id, async (c) => {
    const { rows: [open] } = await c.query(
      `select s.id, s.opened_at, s.opening_float, cash_expected(s.id) expected, (select json_agg(t) from cash_takings(s.id) t) takings
         from cash_sessions s where s.tenant_id = $1 and s.closed_at is null`, [tenant.id]);
    const [{ rows: moves }, { rows: history }, waiting] = await Promise.all([
      c.query("select amount, reason, created_at from cash_movements where tenant_id = $1 and session_id = $2 order by created_at", [tenant.id, open?.id ?? null]),
      c.query(
        `select s.id, s.opened_at, s.closed_at, s.expected, s.counted, (select json_agg(t) from cash_takings(s.id) t) takings
           from cash_sessions s where s.tenant_id = $1 and s.closed_at is not null order by s.opened_at desc limit 30`, [tenant.id]),
      // Like Zenoti's open-invoice check at register close: warn, don't block.
      // Today's visits that have happened (marked, or past their start time) and aren't paid yet.
      open ? waitingToPay(c, tenant.id, tenant.timezone).then((w) => w.filter((x) => x.started && !x.earlier)) : [],
    ]);
    return { open, moves, history, waiting };
  });
  const money = (v: string | number) => formatPrice(v, tenant.currency);
  const byMethod = (t: Takings) => (t ?? []).filter((x) => Number(x.amount)).map((x) => `${PAYMENT_METHOD[x.method]} ${money(x.amount)}`).join(" · ") || "No takings";

  return (
    <Panel className="grid gap-6">
      <PageHeader title="Cash drawer" description="Open the drawer with a float, record cash put in or taken out, then count it and close the day." />
      {!open ? (
        <section className="grid max-w-sm gap-2">
          <h2 className="font-medium">The drawer is closed</h2>
          <ActionForm action={openDrawer} submit="Open drawer">
            <Field label="Opening float (cash in the drawer now)" name="float" inputMode="decimal" defaultValue="0.00" required />
          </ActionForm>
        </section>
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <section className="grid gap-3">
            <h2 className="font-medium">Open since {formatDateTime(open.opened_at, tenant.timezone)}</h2>
            <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm tabular-nums">
              <dt>Opening float</dt><dd className="text-right">{money(open.opening_float)}</dd>
              <dt className="text-muted-foreground">Cash sales / refunds</dt>
              <dd className="text-right">{money(((open.takings as Takings) ?? []).find((x) => x.method === "cash")?.amount ?? 0)}</dd>
              {moves.map((m, i) => (
                <div key={i} className="contents">
                  <dt className="text-muted-foreground">{Number(m.amount) > 0 ? "Cash in" : "Cash out"} · {m.reason}</dt>
                  <dd className="text-right">{money(m.amount)}</dd>
                </div>
              ))}
              <dt className="border-t pt-1 font-medium">Should be in the drawer</dt><dd className="border-t pt-1 text-right font-medium">{money(open.expected)}</dd>
            </dl>
            <p className="text-sm text-muted-foreground">Takings so far: {byMethod(open.takings)}</p>
          </section>
          <div className="grid gap-6">
            <ActionForm key={moves.length} action={moveCash.bind(null, open.id)} submit="Record" variant="outline">
              <div className="grid grid-cols-2 gap-2">
                <SelectField label="Cash" name="direction" options={[{ value: "in", label: "Put in" }, { value: "out", label: "Taken out" }]} />
                <Field label="Amount" name="amount" inputMode="decimal" required />
              </div>
              <Field label="Reason" name="reason" required maxLength={200} placeholder="Change from the bank" />
            </ActionForm>
            <div className="grid gap-3">
              {waiting.length > 0 && (
                <p role="status" className="rounded-xl bg-amber-100 px-4 py-3 text-sm text-amber-950">
                  {waiting.length === 1 ? "1 visit today is" : `${waiting.length} visits today are`} still waiting to pay.{" "}
                  <Link href="/app/pos" className="font-medium underline">Check out</Link>
                </p>
              )}
              <FormDialog label="Close drawer" title="Close cash drawer?" description="Closing ends the day: sales made before it can be refunded but no longer voided.">
                <ActionForm action={closeDrawer.bind(null, open.id)} submit="Confirm close drawer">
                  <p className="text-sm text-muted-foreground">Expected in drawer: <strong className="text-foreground tabular-nums">{money(open.expected)}</strong></p>
                  <Field label="Counted cash" name="counted" inputMode="decimal" required />
                </ActionForm>
              </FormDialog>
            </div>
          </div>
        </div>
      )}

      {history.length > 0 && (
        <section className="grid gap-2">
          <h2 className="font-medium">Closed drawers</h2>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Closed</TableHead><TableHead>Takings</TableHead>
                <TableHead className="text-right">Expected</TableHead><TableHead className="text-right">Counted</TableHead><TableHead className="text-right">Over / short</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {history.map((h) => {
                const v = Number(h.counted) - Number(h.expected);
                return (
                  <TableRow key={h.id}>
                    <TableCell>{formatDateTime(h.closed_at, tenant.timezone)}</TableCell>
                    <TableCell className="whitespace-normal text-muted-foreground">{byMethod(h.takings)}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(h.expected)}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(h.counted)}</TableCell>
                    <TableCell className={`text-right tabular-nums ${v ? "text-destructive" : ""}`}>{v === 0 ? "-" : `${v > 0 ? "+" : "−"}${money(Math.abs(v))}`}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </section>
      )}
    </Panel>
  );
}
