"use client";

import { AlertTriangle, Banknote, CreditCard, Gift, Heart, Landmark, Minus, Percent, Plus, Search, User, Wallet, X } from "lucide-react";
import Link from "next/link";
import { startTransition, useActionState, useState } from "react";
import { SPLIT } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatPrice } from "@/lib/format";
import { fromCents, overLimit, parseDiscount, priceSale, tenderOptions, toCents } from "@/lib/money";
import { Alerts } from "../bookings/status";
import { checkout, type Cart } from "./sales/actions";

type Service = { id: string; name: string; price: string; price_from: boolean; rate: number; category: string | null };
type Product = { id: string; name: string; brand?: string | null; sku?: string | null; barcode?: string | null; price: string; rate: number; retail_stock: number };
type Staff = { id: string; name: string; level_id: string | null };
type PosCustomer = { id: string; name: string; phone: string | null; email: string | null; alerts: string[]; owed?: number };
type Line = Cart["lines"][number] & { key: number };
type Payment = Cart["payments"][number];

const METHODS = [
  ["cash", "Cash", Banknote],
  ["card", "Card", CreditCard],
  ["bank", "Bank", Landmark],
  ["gift_card", "Gift card", Gift],
  ["other", "Other", Wallet],
] as const;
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
  const needle = q.trim().toLowerCase();
  const hitText = (...vals: (string | null | undefined)[]) => !needle || vals.some((v) => v?.toLowerCase().includes(needle));
  const groups = Map.groupBy(services.filter((s) => hitText(s.name, s.category)), (s) => s.category ?? "Other");
  const shown = products.filter((p) => hitText(p.name, p.brand, p.sku, p.barcode));
  const searching = needle.length > 0;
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
          <Input type="search" placeholder="Search services, products, SKU or barcode" aria-label="Search items" value={q} onChange={(e) => setQ(e.target.value)} className={`${field} pl-8`} />
        </label>
        {giftCards && <Button type="button" variant="outline" size="sm" onClick={onGiftCard}><Gift /> Gift card</Button>}
      </div>

      {searching ? (
        groups.size === 0 && shown.length === 0 ? <p className="text-sm text-muted-foreground">Nothing matches.</p> : (
          <div className="grid gap-4">
            {[...groups].map(([category, list]) => (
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
            ))}
            {shown.length > 0 && (
              <div className="grid gap-2">
                <h3 className="text-xs font-medium text-muted-foreground">Products</h3>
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
              </div>
            )}
          </div>
        )
      ) : tab === "services" ? (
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

/** Discount field with an explicit % / fixed-currency switcher above the input, emitting "10%" or "500" for parseDiscount(). */
function DiscountInput({ label, value, onChange, currency, invalid, compact }: {
  label: string;
  value: string;
  onChange: (next: string) => void;
  currency: string;
  invalid: boolean;
  compact?: boolean;
}) {
  const [mode, setMode] = useState<"pct" | "fixed">(() => (value && !value.trim().endsWith("%") ? "fixed" : "pct"));
  const activeMode: "pct" | "fixed" = value ? (value.trim().endsWith("%") ? "pct" : "fixed") : mode;
  const raw = value.replace(/%/g, "").trim();
  const cur = currency.trim() || "Fixed";

  const setType = (next: "pct" | "fixed") => {
    setMode(next);
    if (!raw) return;
    onChange(next === "pct" ? `${raw}%` : raw);
  };

  const handleInput = (text: string) => {
    const hasPct = text.includes("%");
    const cleaned = text.replace(/%/g, "").trim();
    const nextMode = hasPct ? "pct" : activeMode;
    if (hasPct && mode !== "pct") setMode("pct");
    if (!cleaned) return onChange("");
    onChange(nextMode === "pct" ? `${cleaned}%` : cleaned);
  };

  const tab = (active: boolean) =>
    `cursor-pointer rounded px-1.5 py-0.5 text-[11px] font-medium leading-none transition-colors ${
      active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
    }`;

  return (
    <div className="grid gap-1">
      <div className="flex items-center justify-between gap-2">
        <span className={compact ? "text-xs text-muted-foreground" : "text-sm"}>{label}</span>
        <div role="group" aria-label={`${label} type`} className="inline-flex shrink-0 items-center rounded-md border border-input bg-card p-0.5">
          <button type="button" onClick={() => setType("pct")} aria-pressed={activeMode === "pct"} className={tab(activeMode === "pct")}>%</button>
          <button type="button" onClick={() => setType("fixed")} aria-pressed={activeMode === "fixed"} className={tab(activeMode === "fixed")}>{cur}</button>
        </div>
      </div>
      <Input
        aria-label={label}
        inputMode="decimal"
        placeholder={activeMode === "pct" ? "e.g. 10 (%)" : `e.g. 500 (${cur})`}
        value={raw}
        aria-invalid={invalid}
        onChange={(e) => handleInput(e.target.value)}
        className={field}
      />
    </div>
  );
}

/**
 * The cart: lines, discounts, tip and payments, priced live with the same maths as the server (src/lib/money.ts).
 * The server prices it again on submit; this is the preview.
 */
export function CartForm({ currency, inclusive, limitPct, can, giftCards = true, drawerOpen = true, services, products, levelPrices, staff, customers = [], appointmentId, customerId, visit }: {
  currency: string;
  inclusive: boolean;
  limitPct: number | null;
  can: { discount: boolean; overLimit: boolean; price: boolean };
  giftCards?: boolean;
  drawerOpen?: boolean;
  services: Service[];
  products: Product[];
  levelPrices: { service_id: string; level_id: string; price: string }[];
  staff: Staff[];
  customers?: PosCustomer[];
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
  const [showBillDiscount, setShowBillDiscount] = useState(false);
  const [tip, setTip] = useState("");
  const [showTip, setShowTip] = useState(false);
  const [tipStaff, setTipStaff] = useState<string[]>(() => [...new Set(visit.map((v) => v.staffId))]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [walkIn, setWalkIn] = useState({ name: "", phone: "", email: "" });
  const [pickedCustomer, setPickedCustomer] = useState<PosCustomer | null>(null);
  const [custQuery, setCustQuery] = useState("");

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

  const safeCents = (v: string | number) => {
    const c = toCents(v || 0);
    return Number.isFinite(c) && c >= 0 ? c : 0;
  };
  const priced = priceSale(lines.map((l) => ({
    unit: safeCents(l.unit),
    quantity: l.quantity,
    taxRate: l.kind === "service" ? svc.get(l.serviceId ?? "")?.rate ?? 0 : l.kind === "product" ? prod.get(l.productId ?? "")?.rate ?? 0 : 0,
    discount: parseDiscount(l.discount) ?? null,
    noDiscount: l.kind === "gift_card",
  })), parseDiscount(billDiscount) ?? null, inclusive);
  const tipCents = safeCents(tip);
  const due = priced.total + tipCents;
  const paid = payments.reduce((a, p) => a + safeCents(p.amount), 0);
  const remaining = Math.max(0, due - paid);
  const change = Math.max(0, paid - due);
  const tooMuch = !can.overLimit && overLimit(priced, limitPct);
  const mayDiscount = can.discount || can.overLimit;
  const addGiftCard = () => setLines((ls) => [...ls, { key: nextKey(), kind: "gift_card", serviceId: null, productId: null, bookingId: null, staffId: null, quantity: 1, unit: "", discount: "" }]);
  const counts = new Map<string, number>();
  for (const l of lines) { const id = l.serviceId ?? l.productId; if (id) counts.set(id, (counts.get(id) ?? 0) + l.quantity); }
  const lineStaff = staff.filter((s) => lines.some((l) => l.staffId === s.id));
  const tipOptions = lineStaff.length ? lineStaff : staff;
  const activeTipStaff = tipStaff.filter((id) => tipOptions.some((s) => s.id === id));

  const effectiveCustomerId = customerId ?? pickedCustomer?.id ?? null;
  const cart: Cart = {
    appointmentId, customerId: effectiveCustomerId,
    lines, // zod drops `key`
    billDiscount, tip, tipStaff: tipCents ? activeTipStaff : [], payments, walkIn: effectiveCustomerId ? { name: "", phone: "", email: "" } : walkIn,
  };
  const missingCustomer = !effectiveCustomerId && !walkIn.name.trim();
  const submit = missingCustomer ? "Enter customer name" : remaining === 0 ? "Complete sale" : effectiveCustomerId ? `Save, ${money(remaining)} on their balance` : `${money(remaining)} still to pay`;
  const cq = custQuery.trim().toLowerCase();
  const cDigits = cq.replace(/\D/g, "");
  const custMatches = cq ? customers.filter((c) => c.name.toLowerCase().includes(cq) || (c.email && c.email.toLowerCase().includes(cq)) || (cDigits.length >= 2 && c.phone && c.phone.replace(/\D/g, "").includes(cDigits))).slice(0, 5) : [];

  return (
    // Dispatched by hand, as in ActionForm, so an error doesn't reset the form.
    <form action={action} onSubmit={(e) => { e.preventDefault(); const data = new FormData(e.currentTarget); startTransition(() => action(data)); }}
      className={`grid items-start gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] ${SPLIT}`}>
      <input type="hidden" name="cart" value={JSON.stringify(cart)} />
      <Catalogue services={services} products={products} currency={currency} counts={counts} onService={addService} onProduct={addProduct} onGiftCard={addGiftCard} giftCards={giftCards} />

      {/* The bill: its own column on a wide screen (SPLIT), so it stays in view while tiles are tapped. */}
      <section className="grid gap-3.5 rounded-2xl border border-border/70 bg-muted/40 p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="font-heading text-lg font-medium">Bill</h2>
            {lines.length > 0 && (
              <span className="rounded-full bg-card px-2 py-0.5 text-xs font-medium text-muted-foreground ring-1 ring-border/70 tabular-nums">
                {lines.reduce((n, l) => n + l.quantity, 0)} {lines.reduce((n, l) => n + l.quantity, 0) === 1 ? "item" : "items"}
              </span>
            )}
          </div>
          {lines.some((l) => !l.bookingId) && (
            <button
              type="button"
              onClick={() => setLines((ls) => ls.filter((l) => l.bookingId))}
              className="text-xs font-medium text-muted-foreground transition-colors hover:text-destructive"
            >
              Clear items
            </button>
          )}
        </div>

        {!customerId && (
          <fieldset className="grid grid-cols-2 gap-2 rounded-xl border border-border/70 bg-card p-3">
            <legend className="sr-only">Customer</legend>
            <div className="col-span-2 flex items-center justify-between gap-1.5 text-xs font-medium text-muted-foreground">
              <span className="flex items-center gap-1.5"><User aria-hidden className="size-3.5" /> Customer</span>
              {pickedCustomer && (
                <button type="button" onClick={() => setPickedCustomer(null)} className="text-xs text-muted-foreground hover:text-destructive">Change</button>
              )}
            </div>
            {pickedCustomer ? (
              <div className="col-span-2 grid gap-1.5 text-sm">
                <p className="font-medium">{pickedCustomer.name}</p>
                {(pickedCustomer.phone || pickedCustomer.email) && (
                  <p className="text-xs text-muted-foreground">{[pickedCustomer.phone, pickedCustomer.email].filter(Boolean).join(" · ")}</p>
                )}
                {pickedCustomer.alerts.length > 0 && <Alerts alerts={pickedCustomer.alerts} />}
                {pickedCustomer.owed && pickedCustomer.owed > 0 ? (
                  <p role="status" className="rounded-lg border border-amber-300/80 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-950">
                    <strong className="font-semibold">Outstanding balance: {formatPrice(pickedCustomer.owed, currency)}</strong> — collect on{" "}
                    <Link href={`/app/customers/${pickedCustomer.id}`} className="font-medium underline">profile</Link>.
                  </p>
                ) : null}
              </div>
            ) : (
              <>
                {customers.length > 0 && (
                  <div className="col-span-2 grid gap-1">
                    <div className="relative">
                      <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        type="search"
                        aria-label="Search existing customer"
                        placeholder="Search existing customer…"
                        value={custQuery}
                        onChange={(e) => setCustQuery(e.target.value)}
                        className={`${field} pl-8`}
                        autoComplete="off"
                      />
                    </div>
                    {cq && (
                      <div className="rounded-lg border bg-background p-1">
                        {custMatches.length > 0 ? custMatches.map((c) => (
                          <button key={c.id} type="button" onClick={() => { setPickedCustomer(c); setCustQuery(""); }}
                            className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1 text-left text-xs hover:bg-muted">
                            <span className="truncate font-medium">{c.name}</span>
                            <span className="truncate text-muted-foreground">{[c.phone, c.email].filter(Boolean).join(" · ")}</span>
                          </button>
                        )) : (
                          <p className="px-2 py-1 text-xs text-muted-foreground">No match — enter walk-in details below.</p>
                        )}
                      </div>
                    )}
                  </div>
                )}
                <Input aria-label="Customer name" placeholder="Customer name *" required autoComplete="off" maxLength={100} value={walkIn.name} className={`${field} col-span-2`}
                  onChange={(e) => setWalkIn((w) => ({ ...w, name: e.target.value }))} />
                <Input aria-label="Customer phone" placeholder="Phone" type="tel" autoComplete="off" maxLength={30} value={walkIn.phone} className={field}
                  onChange={(e) => setWalkIn((w) => ({ ...w, phone: e.target.value }))} />
                <Input aria-label="Customer email" placeholder="Email" type="email" autoComplete="off" maxLength={200} value={walkIn.email} className={field}
                  onChange={(e) => setWalkIn((w) => ({ ...w, email: e.target.value }))} />
              </>
            )}
          </fieldset>
        )}

        {lines.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border bg-card/60 px-4 py-6 text-center text-sm text-muted-foreground">
            Tap a service, product, or gift card to add to the bill.
          </div>
        ) : (
          <ul className="grid gap-2.5">
            {lines.map((l, i) => {
              const s = l.serviceId ? svc.get(l.serviceId) : undefined;
              const p = l.productId ? prod.get(l.productId) : undefined;
              const editPrice = l.kind === "gift_card" || can.price || s?.price_from;
              const badDiscount = parseDiscount(l.discount) === undefined;
              const linePriced = priced.lines[i];
              return (
                <li key={l.key} className="grid gap-2.5 rounded-xl border border-border/70 bg-card p-3 shadow-[0_1px_2px_rgb(60_20_30/0.03)]">
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-medium leading-snug">{l.kind === "gift_card" ? "Gift card" : (s ?? p)?.name ?? "Item"}</span>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <div className="text-right tabular-nums">
                        {linePriced.discount > 0 && (
                          <span className="mr-1.5 text-xs text-muted-foreground line-through">{money(linePriced.gross)}</span>
                        )}
                        <span className="text-sm font-semibold">{money(linePriced.total)}</span>
                      </div>
                      <Button type="button" variant="ghost" size="icon-sm" aria-label="Remove"
                        className="size-6 text-muted-foreground hover:text-destructive"
                        onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>
                        <X className="size-3.5" />
                      </Button>
                    </div>
                  </div>

                  {l.kind !== "gift_card" ? (
                    <div className="flex items-center gap-2">
                      <div className="min-w-0 flex-1">
                        <Choice label="Staff" value={l.staffId ?? ""} options={[{ value: "", label: l.kind === "product" ? "Sold by nobody" : "No stylist" }, ...staff.map((x) => ({ value: x.id, label: x.name }))]}
                          onChange={(v) => {
                            const nextStaff = v || null;
                            const keepListed = l.kind === "service" && !l.bookingId && (!can.price || l.unit === Number(listed(l.serviceId!, l.staffId)).toFixed(2));
                            update(l.key, { staffId: nextStaff, ...(keepListed && { unit: Number(listed(l.serviceId!, nextStaff)).toFixed(2) }) });
                          }} />
                      </div>
                      <div className="inline-flex h-8 shrink-0 items-center overflow-hidden rounded-lg border border-input bg-background">
                        <button
                          type="button"
                          aria-label="Decrease quantity"
                          disabled={l.quantity <= 1}
                          onClick={() => update(l.key, { quantity: Math.max(1, l.quantity - 1) })}
                          className="grid size-8 place-items-center text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-40"
                        >
                          <Minus className="size-3.5" />
                        </button>
                        <span aria-label="Quantity" className="min-w-7 text-center text-sm font-medium tabular-nums">{l.quantity}</span>
                        <button
                          type="button"
                          aria-label="Increase quantity"
                          disabled={Boolean(l.bookingId) || l.quantity >= 99}
                          onClick={() => update(l.key, { quantity: Math.min(99, l.quantity + 1) })}
                          className="grid size-8 place-items-center text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-40"
                        >
                          <Plus className="size-3.5" />
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">A code is printed on the receipt.</p>
                  )}
                  {p && l.quantity > p.retail_stock && (
                    <p className="flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-400">
                      <AlertTriangle className="size-3.5 shrink-0" />
                      Only {Math.max(p.retail_stock, 0)} in retail stock (selling {l.quantity} will make stock negative).
                    </p>
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    <label className="grid content-end gap-1 text-xs text-muted-foreground">
                      {l.kind === "gift_card" ? "Value" : s?.price_from ? "Price (from)" : "Price"}
                      <Input inputMode="decimal" value={l.unit} readOnly={!editPrice} className={field} onChange={(e) => update(l.key, { unit: e.target.value })} />
                    </label>
                    {l.kind !== "gift_card" && mayDiscount && (
                      <DiscountInput
                        label="Discount"
                        compact
                        value={l.discount}
                        currency={currency}
                        invalid={badDiscount}
                        onChange={(v) => update(l.key, { discount: v })}
                      />
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {/* Quick toggles for optional bill-level adjustments */}
        {((mayDiscount && !showBillDiscount && !billDiscount) || (!showTip && !tip)) && (
          <div className="flex flex-wrap gap-2">
            {mayDiscount && !showBillDiscount && !billDiscount && (
              <Button type="button" variant="outline" size="sm" className="gap-1.5 bg-card" onClick={() => setShowBillDiscount(true)}>
                <Percent className="size-3.5 text-muted-foreground" /> Add bill discount
              </Button>
            )}
            {!showTip && !tip && (
              <Button type="button" variant="outline" size="sm" className="gap-1.5 bg-card" onClick={() => {
                setShowTip(true);
                setTipStaff((t) => {
                  const kept = t.filter((id) => tipOptions.some((s) => s.id === id));
                  return kept.length ? kept : lineStaff.map((s) => s.id);
                });
              }}>
                <Heart className="size-3.5 text-muted-foreground" /> Add tip
              </Button>
            )}
          </div>
        )}

        {mayDiscount && (showBillDiscount || billDiscount) && (
          <div className="relative rounded-xl border border-border/70 bg-card p-3">
            <DiscountInput
              label="Bill discount"
              value={billDiscount}
              currency={currency}
              invalid={parseDiscount(billDiscount) === undefined}
              onChange={setBillDiscount}
            />
            <button
              type="button"
              onClick={() => { setBillDiscount(""); setShowBillDiscount(false); }}
              className="mt-1.5 text-xs text-muted-foreground hover:text-destructive"
            >
              Remove bill discount
            </button>
          </div>
        )}

        {(showTip || tip) && (
          <fieldset className="grid gap-2 rounded-xl border border-border/70 bg-card p-3">
            <div className="flex items-center justify-between gap-2">
              <legend className="text-sm font-medium">Tip</legend>
              <button
                type="button"
                onClick={() => { setTip(""); setShowTip(false); }}
                className="text-xs text-muted-foreground hover:text-destructive"
              >
                Remove
              </button>
            </div>
            <Input inputMode="decimal" placeholder={`0.00 (${currency.trim()})`} value={tip} aria-label="Tip" className={field} onChange={(e) => setTip(e.target.value)} />
            {tipCents > 0 && (
              <div className="flex flex-wrap gap-x-4 gap-y-1.5 pt-1 text-sm">
                {tipOptions.map((s) => (
                  <label key={s.id} className="flex items-center gap-2">
                    <input type="checkbox" className="size-4 accent-primary" checked={activeTipStaff.includes(s.id)}
                      onChange={(e) => setTipStaff(() => (e.target.checked ? [...activeTipStaff, s.id] : activeTipStaff.filter((x) => x !== s.id)))} />
                    {s.name}
                  </label>
                ))}
                {activeTipStaff.length > 1 && <p className="w-full text-xs text-muted-foreground">Split equally.</p>}
              </div>
            )}
          </fieldset>
        )}

        {/* Receipt-style totals card */}
        <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 rounded-xl border border-border/70 bg-card p-3.5 text-sm tabular-nums">
          <dt className="text-muted-foreground">Subtotal</dt>
          <dd className="text-right">{money(priced.subtotal)}</dd>
          {priced.discount > 0 && (
            <>
              <dt className="text-emerald-700 dark:text-emerald-400">Discount</dt>
              <dd className="text-right text-emerald-700 dark:text-emerald-400">−{money(priced.discount)}</dd>
            </>
          )}
          {priced.tax > 0 && (
            <>
              <dt className="text-muted-foreground">Tax{inclusive ? " (included)" : ""}</dt>
              <dd className="text-right">{money(priced.tax)}</dd>
            </>
          )}
          {tipCents > 0 && (
            <>
              <dt className="text-muted-foreground">Tip</dt>
              <dd className="text-right">{money(tipCents)}</dd>
            </>
          )}
          <div className="col-span-2 my-1 border-t border-dashed border-border" />
          <dt className="text-base font-semibold">Total</dt>
          <dd className="text-right text-base font-semibold">{money(due)}</dd>
        </dl>

        {tooMuch && <p className="rounded-lg bg-destructive/10 px-3 py-2 text-xs text-destructive">Exceeds the {limitPct}% discount limit. Approval required to check out.</p>}

        {/* Payment card */}
        <fieldset className="grid gap-3 rounded-xl border border-border/70 bg-card p-3">
          <div className="flex items-center justify-between gap-2">
            <legend className="text-sm font-medium">Payment</legend>
            {lines.length > 0 && (
              <span className={`rounded-full px-2 py-0.5 text-xs font-medium tabular-nums ${
                remaining === 0 ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300" : "bg-muted text-muted-foreground"
              }`}>
                {remaining === 0 ? "Covered" : `${money(remaining)} due`}
              </span>
            )}
          </div>

          {payments.length > 0 && (
            <div className="grid gap-2">
              {payments.map((p, i) => {
                const label = p.method === "cash" ? "Cash received" : METHODS.find(([m]) => m === p.method)?.[1];
                const setAmount = (amount: string) => setPayments((ps) => ps.map((x, j) => (j === i ? { ...x, amount } : x)));
                const rowDue = Math.max(0, due - (paid - safeCents(p.amount)));
                return (
                  <div key={i} className="grid gap-2 rounded-lg bg-muted/50 p-2.5">
                    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-2">
                      <span className="text-sm font-medium">{label}</span>
                      <Input inputMode="decimal" aria-label={label} value={p.amount} className={field} onChange={(e) => setAmount(e.target.value)} />
                      <Button type="button" variant="ghost" size="icon-sm" aria-label="Remove payment"
                        className="size-7 text-muted-foreground hover:text-destructive"
                        onClick={() => setPayments((ps) => ps.filter((_, j) => j !== i))}>
                        <X className="size-3.5" />
                      </Button>
                    </div>
                    {p.method === "cash" && rowDue > 0 && (
                      <div role="group" aria-label="Quick cash amounts" className="flex flex-wrap gap-1">
                        {[rowDue, ...tenderOptions(rowDue)].map((c, k) => (
                          <Button key={c} type="button" variant="outline" size="xs" aria-pressed={safeCents(p.amount) === c} onClick={() => setAmount(fromCents(c))}
                            className="bg-card aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground">
                            {k === 0 ? "Exact" : money(c)}
                          </Button>
                        ))}
                      </div>
                    )}
                    {p.method === "gift_card" && (
                      <Input aria-label="Gift card code" placeholder="Gift card code" value={p.code} className={`${field} font-mono uppercase`}
                        onChange={(e) => setPayments((ps) => ps.map((x, j) => (j === i ? { ...x, code: e.target.value } : x)))} />
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
            {METHODS.filter(([m]) => giftCards || m !== "gift_card").map(([m, label, Icon]) => (
              <Button key={m} type="button" variant="outline" size="sm" disabled={remaining <= 0} className="justify-start gap-1.5 bg-background"
                onClick={() => remaining > 0 && setPayments((ps) => [...ps, { method: m, amount: fromCents(remaining), code: "" }])}>
                <Icon aria-hidden className="size-3.5 text-muted-foreground" />
                <span>{label}</span>
              </Button>
            ))}
          </div>

          {!drawerOpen && payments.some((p) => p.method === "cash") && (
            <p role="alert" className="flex items-start gap-2 rounded-lg bg-amber-100 px-3 py-2 text-xs text-amber-950">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
              <span>
                The cash drawer is closed, so cash taken now won&apos;t appear in a day-end Z report.{" "}
                <Link href="/app/pos/cash" className="font-medium underline">Open cash drawer</Link>.
              </span>
            </p>
          )}
          {change > 0 && (
            <p role="status" className="flex items-baseline justify-between rounded-lg bg-amber-100 px-3 py-2 text-amber-950">
              <span className="text-sm font-medium">Give change</span>
              <span className="text-lg font-semibold tabular-nums">{money(change)}</span>
            </p>
          )}
        </fieldset>

        {state?.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
        <Button type="submit" size="lg" className="h-11 text-base font-medium" disabled={pending || !lines.length || missingCustomer || (remaining > 0 && !effectiveCustomerId)}>
          {pending ? "Please wait…" : submit}
        </Button>
      </section>
    </form>
  );
}
