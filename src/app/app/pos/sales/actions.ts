"use server";

import { randomInt } from "node:crypto";
import { parsePhoneNumberFromString } from "libphonenumber-js";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { FormState } from "@/components/action-form";
import { requireFeaturePermission } from "@/lib/auth/server";
import { pool, withUser, type Db } from "@/lib/db";
import { findOrCreateCustomer } from "@/lib/booking";
import { toE164 } from "@/lib/country";
import { receipt, send } from "@/lib/email";
import { formatPrice } from "@/lib/format";
import { fromCents, overLimit, parseDiscount, priceSale, settle, spread, toCents } from "@/lib/money";
import { firstIssue, optionalEmail } from "@/lib/validation";
import { loadSale, toReceipt } from "./data";

/** A checkout rule said no: rolls the transaction back and becomes the form's error. */
class Refused extends Error {}
function refuse(msg: string): never { throw new Refused(msg); }
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/** The DB's own refusals, in words. Anything else is a bug and is thrown. */
function refusal(e: unknown): FormState {
  if (e instanceof Refused) return { error: e.message };
  const code = (e as { code?: string }).code;
  if (code === "23505") return { error: "This visit has been checked out already." };
  if (code === "23514") return { error: "There isn’t enough left on that gift card." };
  if (code === "23503") return { error: "A staff member or service on this sale no longer exists." };
  if (code === "42501") return { error: "You don’t have permission to do that." };
  throw e;
}

const amount = z.string().trim().regex(/^\d{1,8}(\.\d{1,2})?$/, "Enter amounts like 10 or 12.50.");
const payment = z.object({
  method: z.enum(["cash", "card", "bank", "gift_card", "other"]),
  amount,
  code: z.string().trim().toUpperCase().max(20).default(""),
});

const cartSchema = z.object({
  appointmentId: z.uuid().nullable(),
  customerId: z.uuid().nullable(),
  lines: z.array(z.object({
    kind: z.enum(["service", "product", "gift_card"]),
    serviceId: z.uuid().nullable(),
    productId: z.uuid().nullable().default(null),
    bookingId: z.uuid().nullable(),
    staffId: z.uuid().nullable(),
    quantity: z.number().int().min(1).max(99),
    unit: amount,
    discount: z.string().max(12),
  })).min(1, "Add something to the sale.").max(50),
  billDiscount: z.string().max(12),
  tip: z.union([z.literal(""), amount]),
  tipStaff: z.array(z.uuid()).max(20),
  payments: z.array(payment).max(10),
  // A walk-in's details (a sale started from a visit or a client already has its customer).
  walkIn: z.object({
    name: z.string().trim().max(100),
    phone: z.string().trim().max(30),
    email: optionalEmail.default(null),
  }).default({ name: "", phone: "", email: null }),
});
export type Cart = z.input<typeof cartSchema>;

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I: read aloud at the desk
const giftCode = () => Array.from({ length: 12 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join("");

/** amount (and tendered: the cash handed over, when there was change) in cents. */
type Pay = { method: string; code: string; amount: number; tendered?: number };

/** Records payments; a gift card payment needs a card with that much on it (its trigger takes the amount off). */
async function insertPayments(c: Db, tenantId: string, saleId: string, pays: Pay[], money: (c: number) => string) {
  for (const p of pays) {
    let card: string | null = null;
    if (p.method === "gift_card") {
      const { rows: [g] } = await c.query("select id, balance from gift_cards where tenant_id = $1 and code = $2", [tenantId, p.code]);
      if (!g) refuse(p.code ? `No gift card has the code ${p.code}.` : "Enter the gift card’s code.");
      if (toCents(g.balance) < p.amount) refuse(`Gift card ${p.code} has ${money(toCents(g.balance))} left.`);
      card = g.id;
    }
    await c.query("insert into payments (tenant_id, sale_id, method, amount, gift_card_id, tendered) values ($1, $2, $3, $4, $5, $6)",
      [tenantId, saleId, p.method, fromCents(p.amount), card, p.tendered ? fromCents(p.tendered) : null]);
  }
}

/** Payments as typed → what's recorded (cash change taken off), or the reason they can't be taken. */
function payFor(raw: z.infer<typeof payment>[], due: number) {
  const r = settle(raw.map((p): Pay => ({ method: p.method, code: p.code, amount: toCents(p.amount) })), due);
  return typeof r === "string" ? refuse(r) : r;
}

/**
 * 1.42-1.47, 1.51, 1.53: one sale, priced on the server (the cart's figures are only a preview), numbered, paid in one or
 * more ways, with tips. Less than the total is allowed with a customer: the rest goes on their balance.
 * Service prices are the booking's (or the service's, at the stylist's level); changing one needs prices:update, except
 * raising a "from" price. Discounts need sales:discount, and above the salon's limit sales:discount-over-limit.
 */
export async function checkout(_: FormState, form: FormData): Promise<FormState> {
  const { user, tenant, can, hasFeature } = await requireFeaturePermission("pos", "sales:create");
  const money = (c: number) => formatPrice(fromCents(c), tenant.currency);
  let raw: unknown;
  try { raw = JSON.parse(String(form.get("cart"))); } catch { return { error: "Something went wrong with the cart. Reload the page." }; }
  const input = cartSchema.safeParse(raw);
  if (!input.success) return { error: firstIssue(input.error) };
  const cart = input.data;
  if (!hasFeature("gift_cards") && (cart.lines.some((l) => l.kind === "gift_card") || cart.payments.some((p) => p.method === "gift_card"))) {
    return { error: "Gift cards are switched off for this salon." };
  }
  if (!hasFeature("inventory") && cart.lines.some((l) => l.kind === "product")) {
    return { error: "Inventory is switched off for this salon." };
  }
  if (!hasFeature("discounts") && (cart.billDiscount.trim() !== "" || cart.lines.some((l) => l.discount.trim() !== ""))) {
    return { error: "Checkout discounts are switched off for this salon." };
  }

  let result: { id: string; change: number };
  try {
    result = await withUser(user.id, async (c) => {
      const { rows: [t] } = await c.query("select prices_include_tax, discount_limit_pct::float8 limit_pct, phone from tenants where id = $1", [tenant.id]);
      let customerId = cart.customerId;
      const booked = new Map<string, { service_id: string; price: string }>();
      if (cart.appointmentId) {
        const { rows } = await c.query<{ customer_id: string; id: string; service_id: string; price: string; status: string; expired: boolean }>(
          `select a.customer_id, b.id, b.service_id, b.price, b.status,
                  (b.start_at at time zone $3)::date < (now() at time zone $3)::date expired
             from appointments a
             join bookings b on b.tenant_id = a.tenant_id and b.appointment_id = a.id where a.tenant_id = $1 and a.id = $2`,
          [tenant.id, cart.appointmentId, tenant.timezone]);
        if (!rows.length) refuse("Unknown visit.");
        const active = rows.filter((r) => r.status !== "cancelled" && r.status !== "no_show" && !(r.expired && (r.status === "booked" || r.status === "confirmed")));
        if (!active.length) refuse("This visit has been cancelled or expired and can’t be checked out.");
        customerId = rows[0].customer_id;
        for (const r of active) booked.set(r.id, r);
      } else if (customerId) {
        const { rowCount } = await c.query("select 1 from customers where tenant_id = $1 and id = $2 and anonymised_at is null", [tenant.id, customerId]);
        if (!rowCount) refuse("Unknown customer.");
      } else {
        // Walk-in sale: require the customer's name, and save phone/email if given.
        if (!cart.walkIn.name) refuse("Enter the customer’s name.");
        const country = t.phone ? parsePhoneNumberFromString(t.phone)?.country : undefined;
        const phone = cart.walkIn.phone ? toE164(cart.walkIn.phone, country) : null;
        if (cart.walkIn.phone && !phone) refuse("Enter a valid phone number, or start it with + and the country code.");
        customerId = await findOrCreateCustomer(c, tenant.id, { name: cart.walkIn.name, email: cart.walkIn.email, phone });
      }

      const ids = (f: (l: Cart["lines"][number]) => string | null | undefined) => [...new Set(cart.lines.map(f).filter(Boolean))];
      const [{ rows: services }, { rows: levelPrices }, { rows: products }] = await Promise.all([
        c.query(
          `select v.id, v.name, v.price, v.price_from, coalesce(r.rate, 0)::float8 rate from services v
             left join tax_rates r on r.tenant_id = v.tenant_id and r.id = v.tax_rate_id where v.tenant_id = $1 and v.id = any($2)`,
          [tenant.id, [...ids((l) => l.serviceId), ...[...booked.values()].map((b) => b.service_id)]]),
        c.query(
          `select p.service_id, s.id staff_id, p.price from service_level_prices p
             join staff s on s.tenant_id = p.tenant_id and s.level_id = p.level_id where p.tenant_id = $1 and s.id = any($2)`,
          [tenant.id, ids((l) => l.staffId)]),
        c.query(
          `select p.id, p.name, p.price, p.usage, p.is_active, coalesce(r.rate, 0)::float8 rate from products p
             left join tax_rates r on r.tenant_id = p.tenant_id and r.id = p.tax_rate_id where p.tenant_id = $1 and p.id = any($2)`,
          [tenant.id, ids((l) => l.productId)]),
      ]);
      const svc = new Map(services.map((s) => [s.id, s]));
      const prod = new Map(products.map((p) => [p.id, p]));

      const lines = cart.lines.map((l) => {
        const unit = toCents(l.unit);
        const discount = parseDiscount(l.discount);
        if (discount === undefined) refuse(`“${l.discount}” isn’t a discount. Enter a percentage like 10% or an amount.`);
        if (l.kind === "gift_card") {
          if (unit <= 0) refuse("Enter the gift card’s value.");
          return { kind: l.kind, name: "Gift card", unit, quantity: 1, taxRate: 0, noDiscount: true, staffId: null, itemId: null };
        }
        if (l.kind === "product") {
          // 1.62: professional stock never leaves through the till (sale_line_stock refuses it too).
          const p = prod.get(l.productId ?? "") ?? refuse("Unknown product.");
          if (!p.is_active || p.usage === "professional") refuse(`${p.name} isn’t for sale.`);
          if (unit !== toCents(p.price) && !can("prices:update")) {
            refuse(`${p.name} is ${money(toCents(p.price))}. Give a discount instead, or ask someone who can change prices.`);
          }
          return { kind: l.kind, name: p.name as string, unit, quantity: l.quantity, taxRate: p.rate as number, discount, staffId: l.staffId, itemId: p.id as string };
        }
        const b = l.bookingId ? booked.get(l.bookingId) ?? refuse("That service isn’t part of this visit.") : null;
        const s = svc.get(b?.service_id ?? l.serviceId ?? "") ?? refuse("Unknown service.");
        const listed = toCents(b?.price ?? levelPrices.find((p) => p.service_id === s.id && p.staff_id === l.staffId)?.price ?? s.price);
        if (unit !== listed && !can("prices:update") && !(s.price_from && unit > listed)) {
          refuse(`${s.name} is ${money(listed)}. Give a discount instead, or ask someone who can change prices.`);
        }
        return { kind: l.kind, name: s.name as string, unit, quantity: l.quantity, taxRate: s.rate as number, discount, staffId: l.staffId, itemId: s.id as string };
      });

      const bill = parseDiscount(cart.billDiscount);
      if (bill === undefined) refuse(`“${cart.billDiscount}” isn’t a discount. Enter a percentage like 10% or an amount.`);
      const priced = priceSale(lines, bill ?? null, t.prices_include_tax);
      let approved = false;
      if (priced.discount > 0) {
        if (!can("sales:discount") && !can("sales:discount-over-limit")) refuse("You don’t have permission to give discounts.");
        if (overLimit(priced, t.limit_pct)) {
          if (!can("sales:discount-over-limit")) refuse(`Discounts above ${t.limit_pct}% of the bill need approval. Ask someone who can approve large discounts to check this out.`);
          approved = true;
        }
      }

      const tip = cart.tip ? toCents(cart.tip) : 0;
      if (tip && !cart.tipStaff.length) refuse("Pick who the tip is for.");
      const due = priced.total + tip;
      const { pays, change } = payFor(cart.payments, due);
      const paid = sum(pays.map((p) => p.amount));
      if (paid < due && !customerId) refuse("Take the full amount, or check out for a customer to put the rest on their balance.");

      const { rows: [sale] } = await c.query(
        `insert into sales (tenant_id, customer_id, appointment_id, status, subtotal, discount, tax, total, tax_inclusive, discount_approved_by)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning id`,
        [tenant.id, customerId, cart.appointmentId, paid >= due ? "paid" : "part_paid", fromCents(priced.subtotal), fromCents(priced.discount),
         fromCents(priced.tax), fromCents(priced.total), t.prices_include_tax, approved ? user.id : null]);
      for (const [i, l] of lines.entries()) {
        const p = priced.lines[i];
        const itemId = l.kind === "gift_card"
          ? (await c.query("insert into gift_cards (tenant_id, code, initial, balance) values ($1, $2, $3, $3) returning id",
              [tenant.id, giftCode(), fromCents(p.total)])).rows[0].id
          : l.itemId;
        await c.query(
          `insert into sale_lines (tenant_id, sale_id, position, kind, item_id, name, staff_id, quantity, unit_price, discount, tax_rate, tax, total)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
          [tenant.id, sale.id, i, l.kind, itemId, l.name, l.staffId, l.quantity, fromCents(l.unit), fromCents(p.discount), l.taxRate, fromCents(p.tax), fromCents(p.total)]);
      }
      const tipShares = spread(tip, cart.tipStaff.map(() => 1));
      for (const [i, staffId] of cart.tipStaff.entries()) {
        if (tipShares[i]) await c.query("insert into tips (tenant_id, sale_id, staff_id, amount) values ($1, $2, $3, $4)", [tenant.id, sale.id, staffId, fromCents(tipShares[i])]);
      }
      await insertPayments(c, tenant.id, sale.id, pays, money);
      return { id: sale.id as string, change };
    });
  } catch (e) {
    return refusal(e);
  }
  redirect(`/app/pos/sales/${result.id}${result.change ? `?change=${fromCents(result.change)}` : ""}`);
}

/** 1.53: pays off what's still owed on a sale, in one go or bit by bit. */
export async function takePayment(saleId: string, _: FormState, form: FormData): Promise<FormState> {
  const { user, tenant, hasFeature } = await requireFeaturePermission("pos", "sales:create");
  if (!z.uuid().safeParse(saleId).success) return { error: "Unknown sale." };
  const input = payment.safeParse(Object.fromEntries(form));
  if (!input.success) return { error: firstIssue(input.error) };
  if (input.data.method === "gift_card" && !hasFeature("gift_cards")) return { error: "Gift cards are disabled for this salon." };
  const money = (c: number) => formatPrice(fromCents(c), tenant.currency);
  try {
    const change = await withUser(user.id, async (c) => {
      const { rows: [s] } = await c.query("select status, sale_owed(s) owed from sales s where tenant_id = $1 and id = $2 for update", [tenant.id, saleId]);
      if (!s || !["paid", "part_paid"].includes(s.status) || toCents(s.owed) <= 0) refuse("Nothing is owed on this sale.");
      const { pays, change } = payFor([input.data], toCents(s.owed));
      await insertPayments(c, tenant.id, saleId, pays, money);
      await c.query("update sales set status = 'paid' where id = $1 and sale_owed(sales) <= 0", [saleId]);
      return change;
    });
    refresh();
    return { ok: change ? `Payment taken. Give ${money(change)} change.` : "Payment taken." };
  } catch (e) {
    return refusal(e);
  }
}

const refundSchema = z.object({
  kind: z.enum(["void", "refund"]),
  reason: z.string().trim().min(1, "Say why.").max(300),
  method: z.enum(["cash", "card", "bank", "other"]).default("cash"),
});

/**
 * 1.48 (sales:refund). Void: the whole sale, every payment reversed the way it came, only while its day is open. Refund:
 * chosen lines; what's paid back is what was paid beyond what's still owed, by one method. Tips stay with the stylist.
 * A gift card sold on the sale goes back only if it hasn't been used. The audit log keeps the reason (refunds_audit).
 */
export async function refundSale(saleId: string, _: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requireFeaturePermission("pos", "sales:refund");
  if (!z.uuid().safeParse(saleId).success) return { error: "Unknown sale." };
  const input = refundSchema.safeParse(Object.fromEntries(form));
  if (!input.success) return { error: firstIssue(input.error) };
  const { kind, reason, method } = input.data;
  const wanted = form.getAll("line").map(String);
  try {
    const payout = await withUser(user.id, async (c) => {
      const { rows: [s] } = await c.query("select status, sale_day_open(s) day_open from sales s where tenant_id = $1 and id = $2 for update", [tenant.id, saleId]);
      if (!s || !["paid", "part_paid"].includes(s.status)) refuse("This sale has been voided or refunded already.");
      const [{ rows: lines }, { rows: [m] }] = await Promise.all([
        c.query("select id, kind, item_id, total, refund_id from sale_lines where tenant_id = $1 and sale_id = $2", [tenant.id, saleId]),
        c.query(
          `select coalesce((select sum(amount) from payments where sale_id = $1), 0) paid,
                  coalesce((select sum(amount) from tips where sale_id = $1), 0) tips`, [saleId]),
      ]);
      const open = lines.filter((l) => !l.refund_id);
      const chosen = kind === "void" ? lines : open.filter((l) => wanted.includes(l.id));
      if (kind === "void" && !s.day_open) refuse("This sale’s day is closed. Refund it instead.");
      if (kind === "void" && open.length < lines.length) refuse("Part of this sale has been refunded already. Refund the rest instead.");
      if (!chosen.length) refuse("Pick what to refund.");

      const cards = chosen.filter((l) => l.kind === "gift_card").map((l) => l.item_id);
      if (cards.length) {
        const { rowCount } = await c.query("update gift_cards set balance = 0 where tenant_id = $1 and id = any($2) and balance = initial", [tenant.id, cards]);
        if (rowCount !== cards.length) refuse("A gift card on this sale has been used, so it can’t be taken back.");
      }
      const left = sum(open.filter((l) => !chosen.includes(l)).map((l) => toCents(l.total)));
      const payout = kind === "void" ? toCents(m.paid) : Math.max(0, toCents(m.paid) - left - toCents(m.tips));
      const { rows: [r] } = await c.query(
        "insert into refunds (tenant_id, sale_id, kind, amount, method, reason) values ($1, $2, $3, $4, $5, $6) returning id",
        [tenant.id, saleId, kind, fromCents(payout), kind === "void" ? null : method, reason]);
      if (kind === "void") {
        await c.query(
          `insert into payments (tenant_id, sale_id, method, amount, gift_card_id)
           select tenant_id, sale_id, method, -sum(amount), gift_card_id from payments where sale_id = $1
            group by tenant_id, sale_id, method, gift_card_id having sum(amount) <> 0`, [saleId]);
        await c.query("update sales set status = 'void' where id = $1", [saleId]);
        await c.query(
          `update bookings set status = 'arrived'
            where tenant_id = $1 and appointment_id = (select appointment_id from sales where tenant_id = $1 and id = $2)
              and status = 'completed'`,
          [tenant.id, saleId],
        );
      } else {
        await c.query("update sale_lines set refund_id = $2 where sale_id = $1 and id = any($3)", [saleId, r.id, chosen.map((l) => l.id)]);
        if (payout) await c.query("insert into payments (tenant_id, sale_id, method, amount) values ($1, $2, $3, $4)", [tenant.id, saleId, method, fromCents(-payout)]);
        await c.query(
          `update sales set status = case when not exists (select 1 from sale_lines where sale_id = $1 and refund_id is null) then 'refunded'
                                          when sale_owed(sales) <= 0 then 'paid' else 'part_paid' end where id = $1`, [saleId]);
      }
      return payout;
    });
    refresh();
    const back = payout ? ` Pay back ${formatPrice(fromCents(payout), tenant.currency)}.` : "";
    return { ok: (kind === "void" ? "Sale voided." : "Refunded.") + back };
  } catch (e) {
    return refusal(e);
  }
}

/** 1.49: emails the receipt to the customer, or to any address typed at the desk. */
export async function emailReceipt(saleId: string, _: FormState, form: FormData): Promise<FormState> {
  const { user, tenant, hasFeature } = await requireFeaturePermission("pos", "sales:view");
  if (!hasFeature("email_notifications")) return { error: "Email notifications are disabled for this salon." };
  const to = z.email("Enter a valid email.").safeParse(String(form.get("email") ?? "").trim().toLowerCase());
  if (!to.success) return { error: firstIssue(to.error) };
  if (!z.uuid().safeParse(saleId).success) return { error: "Unknown sale." };
  const s = await withUser(user.id, (c) => loadSale(c, tenant.id, saleId));
  if (!s) return { error: "Unknown sale." };
  const ok = await send(pool, "email", toReceipt(s).salon, receipt(toReceipt(s), to.data));
  if (!ok) return { error: "Couldn't send the receipt email. Check email settings and try again." };
  return { ok: `Receipt sent to ${to.data}.` };
}
