"use client";

import { Gift, Search, X } from "lucide-react";
import { startTransition, useActionState, useState } from "react";
import { SPLIT } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatPrice } from "@/lib/format";
import { fromCents, overLimit, parseDiscount, priceSale, tenderOptions, toCents } from "@/lib/money";
import { checkout, type Cart } from "./sales/actions";

type Service = { id: string; name: string; price: string; price_from: boolean; rate: number; category: string | null };
type Product = { id: string; name: string; price: string; rate: number; retail_stock: number };
type Staff = { id: string; name: string; level_id: string | null };
type Line = Cart["lines"][number] & { key: number };
type Payment = Cart["payments"][number];

const METHODS = [["cash", "Cash"], ["card", "Card"], ["bank", "Bank transfer"], ["gift_card", "Gift card"], ["other", "Other"]] as const;
const field = "h-8 rounded-lg bg-card";

/** A themed dropdown whose value the cart holds. */
function Choice({ label, value, onChange, options, className }: {
  label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; className?: string;
}) {
  return (
    <Select items={options} value={value} onValueChange={(v) => onChange(String(v ?? ""))}>
      <SelectTrigger aria-label={label} className={`h-8 w-full rounded-lg bg-card px-3 text-sm ${className ?? ""}`}><SelectValue /></SelectTrigger>
      <SelectContent className="rounded-xl p-1" alignItemWithTrigger={false}>
        {options.map((o) => <SelectItem key={o.value} value={o.value} className="py-1.5">{o.label}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

/** Tap-to-add tiles, like a till: services grouped by category, retail products, a search over both. */
function Catalogue({ services, products, currency, counts, onService, onProduct, onGiftCard, giftCards }: {
  services: Service[]; products: Product[]; currency: string; counts: Map<string, number>;
  onService: (id: string) => void; onProduct: (id: string) => void; onGiftCard: () => void; giftCards: boolean;
}) {
  const [tab, setTab] = useState<"services" | "products">("services");
  const [q, setQ] = useState("");
  const hit = (name: string) => name.toLowerCase().includes(q.trim().toLowerCase());
  const groups = Map.groupBy(services.filter((s) => hit(s.name)), (s) => s.category ?? "Other");
  const shown = products.filter((p) => hit(p.name));
  const tile = "relative grid min-h-20 content-between gap-1 rounded-xl bg-card p-3 text-left text-sm shadow-panel transition hover:-translate-y-px hover:shadow-raised active:scale-[0.98]";
  const badge = (id: string) => counts.get(id) ? (
    <span className="absolute top-1.5 right-1.5 grid size-5 place-items-center rounded-full bg-primary text-xs font-medium text-primary-foreground">{counts.get(id)}</span>
  ) : null;

  return (
    <section className="grid content-start gap-3 lg:-m-1 lg:p-1">
      <div className="flex flex-wrap items-center gap-2">
        {products.length > 0 && (
          <div role="tablist" aria-label="Catalogue" className="flex rounded-lg bg-muted p-0.5 text-sm">
            {(["services", "products"] as const).map((t) => (
              <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
                className={`rounded-md px-3 py-1 capitalize text-muted-foreground hover:text-foreground ${tab === t ? "bg-card font-medium text-foreground shadow-[0_1px_2px_rgba(28,25,23,0.06)]" : ""}`}>
                {t}
              </button>
            ))}
          </div>
        )}
        <label className="relative min-w-40 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" placeholder="Search" aria-label="Search items" value={q} onChange={(e) => setQ(e.target.value)} className={`${field} pl-8`} />
        </label>
        {giftCards && <Button type="button" variant="outline" size="sm" onClick={onGiftCard}><Gift /> Gift card</Button>}
      </div>

      {tab === "services" ? (
        services.length === 0 ? <p className="rounded-xl bg-muted p-4 text-sm text-muted-foreground">No services yet. Add them under Services.</p>
        : groups.size === 0 ? <p className="text-sm text-muted-foreground">Nothing matches.</p>
        : [...groups].map(([category, list]) => (
          <div key={category} className="grid gap-2">
            <h3 className="text-xs font-medium text-muted-foreground">{category}</h3>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
              {list.map((s) => (
                <button key={s.id} type="button" className={tile} onClick={() => onService(s.id)}>
                  {badge(s.id)}
                  <span className="line-clamp-2 pr-5 font-medium">{s.name}</span>
                  <span className="text-muted-foreground tabular-nums">{formatPrice(s.price, currency, s.price_from)}</span>
                </button>
              ))}
            </div>
          </div>
        ))
      ) : shown.length === 0 ? <p className="text-sm text-muted-foreground">Nothing matches.</p> : (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
          {shown.map((p) => (
            <button key={p.id} type="button" className={tile} onClick={() => onProduct(p.id)}>
              {badge(p.id)}
              <span className="line-clamp-2 pr-5 font-medium">{p.name}</span>
              <span className="flex justify-between gap-2 tabular-nums">
                <span className="text-muted-foreground">{formatPrice(p.price, currency)}</span>
                <span className={`text-xs ${p.retail_stock > 0 ? "text-muted-foreground" : "text-destructive"}`}>{p.retail_stock} left</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

/**
 * The cart: lines, discounts, tip and payments, priced live with the same maths as the server (src/lib/money.ts).
 * The server prices it again on submit; this is the preview.
 */
export function CartForm({ currency, inclusive, limitPct, can, giftCards = true, services, products, levelPrices, staff, appointmentId, customerId, visit }: {
  currency: string;
  inclusive: boolean;
  limitPct: number | null;
  can: { discount: boolean; overLimit: boolean; price: boolean };
  giftCards?: boolean;
  services: Service[];
  products: Product[];
  levelPrices: { service_id: string; level_id: string; price: string }[];
  staff: Staff[];
  appointmentId: string | null;
  customerId: string | null;
  visit: { bookingId: string; serviceId: string; staffId: string; price: string }[];
}) {
  const [state, action, pending] = useActionState(checkout, undefined);
  const svc = new Map(services.map((s) => [s.id, s]));
  const prod = new Map(products.map((p) => [p.id, p]));
  const money = (c: number) => formatPrice(fromCents(c), currency);
  /** The service's price, at the stylist's level if it has one. */
  const listed = (serviceId: string, staffId: string | null) => {
    const level = staff.find((s) => s.id === staffId)?.level_id;
    return levelPrices.find((p) => p.service_id === serviceId && p.level_id === level)?.price ?? svc.get(serviceId)?.price ?? "0";
  };

  const [lines, setLines] = useState<Line[]>(() => visit.map((v, key) => ({
    key, kind: "service", serviceId: v.serviceId, productId: null, bookingId: v.bookingId, staffId: v.staffId, quantity: 1, unit: Number(v.price).toFixed(2), discount: "",
  })));
  const [billDiscount, setBillDiscount] = useState("");
  const [tip, setTip] = useState("");
  const [tipStaff, setTipStaff] = useState<string[]>(() => [...new Set(visit.map((v) => v.staffId))]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [walkIn, setWalkIn] = useState({ name: "", phone: "" });

  const update = (key: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const nextKey = () => Math.max(-1, ...lines.map((l) => l.key)) + 1;
  const addService = (id: string) => {
    const staffId = lines.findLast((l) => l.staffId)?.staffId ?? null;
    setLines((ls) => [...ls, { key: nextKey(), kind: "service", serviceId: id, productId: null, bookingId: null, staffId, quantity: 1, unit: Number(listed(id, staffId)).toFixed(2), discount: "" }]);
  };
  /** 1.43: a retail product; the stylist on it (optional) earns its commission. */
  const addProduct = (id: string) => {
    const same = lines.find((l) => l.productId === id);
    if (same) return update(same.key, { quantity: Math.min(99, same.quantity + 1) }); // tapping again sells one more
    const staffId = lines.findLast((l) => l.staffId)?.staffId ?? null;
    setLines((ls) => [...ls, { key: nextKey(), kind: "product", serviceId: null, productId: id, bookingId: null, staffId, quantity: 1, unit: Number(prod.get(id)?.price ?? 0).toFixed(2), discount: "" }]);
  };

  const priced = priceSale(lines.map((l) => ({
    unit: toCents(l.unit || 0),
    quantity: l.quantity,
    taxRate: l.kind === "service" ? svc.get(l.serviceId ?? "")?.rate ?? 0 : l.kind === "product" ? prod.get(l.productId ?? "")?.rate ?? 0 : 0,
    discount: parseDiscount(l.discount) ?? null,
    noDiscount: l.kind === "gift_card",
  })), parseDiscount(billDiscount) ?? null, inclusive);
  const tipCents = toCents(tip || 0);
  const due = priced.total + tipCents;
  const paid = payments.reduce((a, p) => a + toCents(p.amount || 0), 0);
  const remaining = Math.max(0, due - paid);
  const change = Math.max(0, paid - due);
  const tooMuch = !can.overLimit && overLimit(priced, limitPct);
  const mayDiscount = can.discount || can.overLimit;
  const addGiftCard = () => setLines((ls) => [...ls, { key: nextKey(), kind: "gift_card", serviceId: null, productId: null, bookingId: null, staffId: null, quantity: 1, unit: "", discount: "" }]);
  const counts = new Map<string, number>();
  for (const l of lines) { const id = l.serviceId ?? l.productId; if (id) counts.set(id, (counts.get(id) ?? 0) + l.quantity); }
  const lineStaff = staff.filter((s) => lines.some((l) => l.staffId === s.id));

  const cart: Cart = {
    appointmentId, customerId,
    lines, // zod drops `key`
    billDiscount, tip, tipStaff: tipCents ? tipStaff : [], payments, walkIn,
  };
  const submit = remaining === 0 ? "Complete sale" : customerId ? `Save, ${money(remaining)} on their balance` : `${money(remaining)} still to pay`;

  return (
    // Dispatched by hand, as in ActionForm, so an error doesn't reset the form.
    <form action={action} onSubmit={(e) => { e.preventDefault(); const data = new FormData(e.currentTarget); startTransition(() => action(data)); }}
      className={`grid items-start gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] ${SPLIT}`}>
      <input type="hidden" name="cart" value={JSON.stringify(cart)} />
      <Catalogue services={services} products={products} currency={currency} counts={counts} onService={addService} onProduct={addProduct} onGiftCard={addGiftCard} giftCards={giftCards} />

      {/* The bill: its own column on a wide screen (SPLIT), so it stays in view while tiles are tapped. */}
      <section className="grid gap-4 rounded-xl bg-muted/50 p-4">
        <h2 className="font-medium">Bill</h2>
        {!customerId && (
          // A walk-in's name goes on the bill; name and phone show in Sales, and the phone finds them next time.
          <fieldset className="grid grid-cols-2 gap-2">
            <legend className="mb-1 text-sm text-muted-foreground">Customer (optional)</legend>
            <Input aria-label="Customer name" placeholder="Name" autoComplete="off" maxLength={100} value={walkIn.name} className={field}
              onChange={(e) => setWalkIn((w) => ({ ...w, name: e.target.value }))} />
            <Input aria-label="Customer phone" placeholder="Phone" type="tel" autoComplete="off" maxLength={30} value={walkIn.phone} className={field}
              onChange={(e) => setWalkIn((w) => ({ ...w, phone: e.target.value }))} />
          </fieldset>
        )}
        {lines.length === 0 && <p className="rounded-xl bg-card p-4 text-sm text-muted-foreground">Tap a service, a product or a gift card to add it.</p>}
        <ul className="grid gap-2">
          {lines.map((l, i) => {
            const s = l.serviceId ? svc.get(l.serviceId) : undefined;
            const p = l.productId ? prod.get(l.productId) : undefined;
            const editPrice = l.kind === "gift_card" || can.price || s?.price_from;
            const badDiscount = parseDiscount(l.discount) === undefined;
            return (
              <li key={l.key} className="grid gap-2 rounded-xl bg-muted/50 p-3">
                <div className="flex items-center gap-2">
                  <span className="mr-auto font-medium">{l.kind === "gift_card" ? "Gift card" : (s ?? p)?.name ?? "Item"}</span>
                  <span className="text-sm tabular-nums">{money(priced.lines[i].total)}</span>
                  {!l.bookingId && (
                    <Button type="button" variant="ghost" size="icon-sm" aria-label="Remove" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}><X /></Button>
                  )}
                </div>
                <div className="grid grid-cols-4 gap-2">
                  {l.kind !== "gift_card" ? (
                    <>
                      <Choice label="Staff" className="col-span-3" value={l.staffId ?? ""} options={[{ value: "", label: l.kind === "product" ? "Sold by nobody" : "No stylist" }, ...staff.map((x) => ({ value: x.id, label: x.name }))]}
                        onChange={(v) => update(l.key, { staffId: v || null, ...(l.kind === "service" && !l.bookingId && !can.price && { unit: Number(listed(l.serviceId!, v || null)).toFixed(2) }) })} />
                      <Input aria-label="Quantity" type="number" min={1} max={99} value={l.quantity} className={field}
                        onChange={(e) => update(l.key, { quantity: Math.min(99, Math.max(1, Number(e.target.value) || 1)) })} />
                    </>
                  ) : <p className="col-span-4 text-xs text-muted-foreground">A code is printed on the receipt.</p>}
                  <label className="col-span-2 grid text-xs text-muted-foreground">
                    {l.kind === "gift_card" ? "Value" : s?.price_from ? "Price (from)" : "Price"}
                    <Input inputMode="decimal" value={l.unit} readOnly={!editPrice} className={field} onChange={(e) => update(l.key, { unit: e.target.value })} />
                  </label>
                  {l.kind !== "gift_card" && mayDiscount && (
                    <label className="col-span-2 grid text-xs text-muted-foreground">
                      Discount
                      <Input placeholder="e.g. 10%" value={l.discount} aria-invalid={badDiscount} className={field} onChange={(e) => update(l.key, { discount: e.target.value })} />
                    </label>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        {mayDiscount && (
          <label className="grid gap-1 text-sm">
            Discount on the bill
            <Input placeholder="e.g. 10% or 500" value={billDiscount} aria-invalid={parseDiscount(billDiscount) === undefined} className={field} onChange={(e) => setBillDiscount(e.target.value)} />
          </label>
        )}
        <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm tabular-nums">
          <dt>Subtotal</dt><dd className="text-right">{money(priced.subtotal)}</dd>
          {priced.discount > 0 && <><dt>Discount</dt><dd className="text-right">−{money(priced.discount)}</dd></>}
          {priced.tax > 0 && <><dt>Tax{inclusive ? " (included)" : ""}</dt><dd className="text-right">{money(priced.tax)}</dd></>}
          <dt className="font-medium">Total</dt><dd className="text-right font-medium">{money(priced.total)}</dd>
        </dl>
        {tooMuch && <p className="text-sm text-destructive">That&apos;s more than the {limitPct}% discount limit. Someone who can approve large discounts has to check this out.</p>}

        <fieldset className="grid gap-2">
          <legend className="mb-1 text-sm font-medium">Tip</legend>
          <Input inputMode="decimal" placeholder="No tip" value={tip} aria-label="Tip" className={field} onChange={(e) => setTip(e.target.value)} />
          {tipCents > 0 && (
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
              {(lineStaff.length ? lineStaff : staff).map((s) => (
                <label key={s.id} className="flex items-center gap-2">
                  <input type="checkbox" className="size-4 accent-primary" checked={tipStaff.includes(s.id)}
                    onChange={(e) => setTipStaff((t) => (e.target.checked ? [...t, s.id] : t.filter((x) => x !== s.id)))} />
                  {s.name}
                </label>
              ))}
              {tipStaff.length > 1 && <p className="w-full text-xs text-muted-foreground">Split equally.</p>}
            </div>
          )}
        </fieldset>

        <fieldset className="grid gap-2">
          <legend className="mb-1 text-sm font-medium">Payment · {money(due)} due</legend>
          {payments.map((p, i) => {
            const label = p.method === "cash" ? "Cash received" : METHODS.find(([m]) => m === p.method)?.[1];
            const setAmount = (amount: string) => setPayments((ps) => ps.map((x, j) => (j === i ? { ...x, amount } : x)));
            // Cash: what the customer hands over, so the change can be worked out. What this row still has to cover:
            const rowDue = Math.max(0, due - (paid - toCents(p.amount || 0)));
            return (
            <div key={i} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-2">
              <span className="self-center text-sm">{label}</span>
              <Input inputMode="decimal" aria-label={label} value={p.amount} className={field} onChange={(e) => setAmount(e.target.value)} />
              <Button type="button" variant="ghost" size="icon-sm" aria-label="Remove payment" onClick={() => setPayments((ps) => ps.filter((_, j) => j !== i))}><X /></Button>
              {p.method === "cash" && rowDue > 0 && (
                <div role="group" aria-label="Quick cash amounts" className="col-span-3 flex flex-wrap gap-1">
                  {[rowDue, ...tenderOptions(rowDue)].map((c, k) => (
                    <Button key={c} type="button" variant="outline" size="xs" aria-pressed={toCents(p.amount || 0) === c} onClick={() => setAmount(fromCents(c))}
                      className="aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground">
                      {k === 0 ? "Exact" : money(c)}
                    </Button>
                  ))}
                </div>
              )}
              {p.method === "gift_card" && (
                <Input aria-label="Gift card code" placeholder="Gift card code" value={p.code} className={`${field} col-span-2 font-mono uppercase`}
                  onChange={(e) => setPayments((ps) => ps.map((x, j) => (j === i ? { ...x, code: e.target.value } : x)))} />
              )}
            </div>
            );
          })}
          <div className="flex flex-wrap gap-1">
            {METHODS.filter(([m]) => giftCards || m !== "gift_card").map(([m, label]) => (
              <Button key={m} type="button" variant="outline" size="sm"
                onClick={() => setPayments((ps) => [...ps, { method: m, amount: fromCents(remaining), code: "" }])}>
                + {label}
              </Button>
            ))}
          </div>
          <dl className="grid grid-cols-[1fr_auto] gap-x-4 text-sm tabular-nums">
            {remaining > 0 && <><dt>Still to pay</dt><dd className="text-right">{money(remaining)}</dd></>}
          </dl>
          {change > 0 && (
            <p role="status" className="flex items-baseline justify-between rounded-lg bg-amber-100 px-3 py-2 text-amber-950">
              <span className="font-medium">Give change</span>
              <span className="text-xl font-semibold tabular-nums">{money(change)}</span>
            </p>
          )}
        </fieldset>

        {state?.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
        <Button type="submit" size="lg" disabled={pending || !lines.length || (remaining > 0 && !customerId)}>
          {pending ? "Please wait…" : submit}
        </Button>
      </section>
    </form>
  );
}
