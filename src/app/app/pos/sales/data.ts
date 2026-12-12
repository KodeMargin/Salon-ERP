import type { Db } from "@/lib/db";
import type { ReceiptData } from "@/lib/email";

/** Must match sales_status_check (006_schema_decisions.sql). */
export const SALE_STATUS: Record<string, string> = { open: "Open", paid: "Paid", part_paid: "Part paid", void: "Void", refunded: "Refunded" };
export const SALE_TONE: Record<string, string> = { open: "tone-slate", paid: "tone-sage", part_paid: "tone-clay", void: "tone-grey", refunded: "tone-stone" };

/** One sale with everything its page, receipt and refund form need. null = not found (or not visible: RLS). */
export async function loadSale(db: Db, tenantId: string, id: string) {
  const { rows: [s] } = await db.query(
    `select s.id, s.tenant_id, s.number, s.status, s.created_at, s.customer_id, s.appointment_id, s.tax_inclusive, s.subtotal, s.discount, s.tax, s.total,
            sale_owed(s) owed, sale_day_open(s) day_open, c.name customer, c.email customer_email, c.phone customer_phone,
            t.name salon_name, t.email salon_email, t.address, t.phone, t.tax_id, t.receipt_header, t.receipt_footer, t.receipt_paper,
            t.receipt_show_logo, t.logo_url, t.currency, t.timezone
       from sales s join tenants t on t.id = s.tenant_id
       left join customers c on c.tenant_id = s.tenant_id and c.id = s.customer_id
      where s.tenant_id = $1 and s.id = $2`, [tenantId, id]);
  if (!s) return null;
  const [{ rows: lines }, { rows: tips }, { rows: payments }, { rows: refunds }] = await Promise.all([
    db.query(
      `select l.id, l.kind, l.name, l.quantity, l.unit_price, l.discount, l.tax_rate, l.tax, l.total, l.refund_id, st.name staff, g.code
         from sale_lines l left join staff st on st.tenant_id = l.tenant_id and st.id = l.staff_id
         left join gift_cards g on l.kind = 'gift_card' and g.tenant_id = l.tenant_id and g.id = l.item_id
        where l.tenant_id = $1 and l.sale_id = $2 order by l.position`, [tenantId, id]),
    db.query("select st.name staff, t.amount from tips t join staff st on st.tenant_id = t.tenant_id and st.id = t.staff_id where t.tenant_id = $1 and t.sale_id = $2", [tenantId, id]),
    db.query("select method, amount, tendered, created_at from payments where tenant_id = $1 and sale_id = $2 order by created_at", [tenantId, id]),
    db.query("select kind, amount, method, reason, created_at from refunds where tenant_id = $1 and sale_id = $2 order by created_at", [tenantId, id]),
  ]);
  return { ...s, lines, tips, payments, refunds };
}

export type Sale = NonNullable<Awaited<ReturnType<typeof loadSale>>>;

export const toReceipt = (s: Sale): ReceiptData => ({
  salon: {
    id: s.tenant_id, name: s.salon_name, email: s.salon_email, address: s.address, phone: s.phone, tax_id: s.tax_id,
    header: s.receipt_header, footer: s.receipt_footer, logo: s.receipt_show_logo ? s.logo_url : null, currency: s.currency, timezone: s.timezone,
  },
  number: s.number, created_at: s.created_at, status: s.status, customer: s.customer, inclusive: s.tax_inclusive,
  subtotal: s.subtotal, discount: s.discount, tax: s.tax, total: s.total, owed: s.owed,
  lines: s.lines.map((l: Record<string, string>) => ({ ...l, quantity: Number(l.quantity), refunded: Boolean(l.refund_id) })) as ReceiptData["lines"],
  tips: s.tips,
  payments: s.payments,
});
