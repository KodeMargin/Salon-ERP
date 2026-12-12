"use client";

import { Search, UserPlus, X } from "lucide-react";
import { useState } from "react";
import { Field, SelectField } from "@/components/action-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatPrice } from "@/lib/format";
import { Alerts } from "../status";

export type PickerCustomer = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  alerts: string[];
  allergies: string | null;
  preferred_staff_id: string | null;
  owed?: number;
};

export function CustomerPicker({
  customers,
  initial,
  country,
  countryOptions,
  currency,
  walkIn,
}: {
  customers: PickerCustomer[];
  initial: PickerCustomer | null;
  country: string;
  countryOptions: { value: string; label: string }[];
  currency: string;
  walkIn?: boolean;
}) {
  const [selected, setSelected] = useState<PickerCustomer | null>(initial);
  const [query, setQuery] = useState("");
  const [guestName, setGuestName] = useState("");

  const q = query.trim().toLowerCase();
  const digits = q.replace(/\D/g, "");
  const matches = q
    ? customers.filter((c) =>
        c.name.toLowerCase().includes(q)
        || (c.email && c.email.toLowerCase().includes(q))
        || (digits.length >= 2 && c.phone && c.phone.replace(/\D/g, "").includes(digits)),
      ).slice(0, 6)
    : [];

  if (selected) {
    return (
      <div className="grid gap-2">
        <Alerts alerts={selected.alerts} allergies={selected.allergies} />
        {selected.owed && selected.owed > 0 ? (
          <p role="status" className="rounded-xl border border-amber-300/80 bg-amber-50 px-3 py-2 text-xs text-amber-950">
            <strong className="font-semibold">Outstanding balance: {formatPrice(selected.owed, currency)}</strong> — collect at this appointment.
          </p>
        ) : null}
        <div className="flex items-center justify-between gap-2 rounded-xl border bg-muted/40 px-3 py-2 text-sm">
          <div className="min-w-0">
            <p className="truncate font-medium">{selected.name}</p>
            {(selected.email || selected.phone) && (
              <p className="truncate text-xs text-muted-foreground">
                {[selected.phone, selected.email].filter(Boolean).join(" · ")}
              </p>
            )}
          </div>
          <Button type="button" variant="ghost" size="xs" onClick={() => setSelected(null)} className="shrink-0 gap-1">
            <X className="size-3.5" /> Change
          </Button>
        </div>
        <input type="hidden" name="customerId" value={selected.id} />
        <input type="hidden" name="name" value="" />
        <input type="hidden" name="email" value="" />
        <input type="hidden" name="phone" value="" />
        <input type="hidden" name="phoneCountry" value="" />
      </div>
    );
  }

  return (
    <div className="grid gap-3">
      {customers.length > 0 && (
        <div className="grid gap-1.5">
          <label className="text-sm font-medium">Find existing customer</label>
          <div className="relative">
            <Search aria-hidden className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
            <Input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by name, phone or email…"
              className="pl-8"
              autoComplete="off"
            />
          </div>
          {q && (
            <div className="rounded-xl border bg-card p-1 shadow-sm">
              {matches.length > 0 ? (
                <ul className="grid gap-0.5">
                  {matches.map((c) => (
                    <li key={c.id}>
                      <button
                        type="button"
                        onClick={() => { setSelected(c); setQuery(""); }}
                        className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm hover:bg-muted"
                      >
                        <span className="truncate font-medium">{c.name}</span>
                        <span className="truncate text-xs text-muted-foreground">
                          {[c.phone, c.email].filter(Boolean).join(" · ")}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="px-2.5 py-1.5 text-xs text-muted-foreground">No existing customer matches — enter their details below.</p>
              )}
            </div>
          )}
        </div>
      )}

      <div className="grid gap-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Or new customer</span>
          {walkIn && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="gap-1 text-xs"
              onClick={() => setGuestName("Walk-in guest")}
            >
              <UserPlus className="size-3.5" /> Quick walk-in guest
            </Button>
          )}
        </div>
        <Field
          label="Customer name"
          name="name"
          placeholder="e.g. Nethmi Perera"
          value={guestName}
          onChange={(e) => setGuestName(e.target.value)}
          required
          maxLength={100}
        />
        <Field label="Email" name="email" type="email" placeholder="name@example.com" maxLength={200} />
        <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-2">
          <SelectField label="Country code" name="phoneCountry" options={countryOptions} defaultValue={country} />
          <Field label="Phone" name="phone" type="tel" placeholder="77 123 4567" maxLength={30} />
        </div>
      </div>
    </div>
  );
}
