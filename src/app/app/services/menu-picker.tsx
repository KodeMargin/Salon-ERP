"use client";

import { Check, Plus, X } from "lucide-react";
import { startTransition, useActionState, useEffect, useState } from "react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SERVICE_MENU } from "@/lib/service-menu";
import { addFromMenu } from "./actions";

/**
 * The ready-made salon menu as a picker: a category pill row, tap a card to select a service (its minutes and price
 * open on the card), choose who does the category, add everything selected at once. Field names are what
 * addFromMenu reads: pick, min_<c:s>, price_<c:s>, staff_<c>, and for the salon's own services own, own_name_<c:n>, own_min_<c:n>, own_price_<c:n>.
 */
export function MenuPicker({ have, staff, pricing, currency }: {
  have: string[]; // lower-cased names the salon already has
  staff: { value: string; label: string }[] | null; // null: this login can't set who does what
  pricing: boolean;
  currency: string;
}) {
  const [state, action, pending] = useActionState(addFromMenu, undefined);
  const [tab, setTab] = useState(0);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [focus, setFocus] = useState<string | null>(null); // the card just tapped: its price gets the cursor
  const [own, setOwn] = useState<{ key: string; ci: number }[]>([]); // services the salon adds itself, beyond the menu
  const [next, setNext] = useState(0);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- clear after a successful add
  useEffect(() => { if (state?.ok) { setPicked(new Set()); setOwn([]); } }, [state]);
  const addOwn = (ci: number) => { setOwn((o) => [...o, { key: `${ci}:${next}`, ci }]); setNext((n) => n + 1); };
  const total = picked.size + own.length;
  const owned = new Set(have);
  const isOwned = (ci: number, si: number) => owned.has(SERVICE_MENU[ci].services[si][0].toLowerCase());
  const inCat = (ci: number) => SERVICE_MENU[ci].services.filter((_, si) => picked.has(`${ci}:${si}`)).length + own.filter((o) => o.ci === ci).length;
  const toggle = (key: string) => { setFocus(key); setPicked((p) => { const n = new Set(p); if (n.has(key)) n.delete(key); else n.add(key); return n; }); };
  const selectAll = (ci: number) => { setFocus(null); setPicked((p) => {
    const n = new Set(p);
    SERVICE_MENU[ci].services.forEach((_, si) => { if (!isOwned(ci, si)) n.add(`${ci}:${si}`); });
    return n;
  }); };

  return (
    // Dispatched by hand, as in ActionForm, so an error doesn't clear what was typed.
    // noValidate: hidden category tabs hold selected inputs; native HTML5 validation silently blocks submit on hidden fields.
    <form noValidate action={action} onSubmit={(e) => {
      e.preventDefault();
      const form = e.currentTarget;
      for (const el of Array.from(form.elements)) {
        if (el instanceof HTMLInputElement && !el.disabled && !el.checkValidity()) {
          const panel = el.closest<HTMLElement>("[data-cat-idx]");
          if (panel) setTab(Number(panel.dataset.catIdx));
          requestAnimationFrame(() => { el.focus(); el.reportValidity(); });
          return;
        }
      }
      const data = new FormData(form);
      startTransition(() => action(data));
    }} className="grid gap-4">
      <div role="tablist" aria-label="Categories" className="flex flex-wrap gap-2">
        {SERVICE_MENU.map((c, ci) => (
          <button key={c.category} type="button" role="tab" aria-selected={tab === ci} onClick={() => setTab(ci)}
            className={cn("flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors hover:bg-muted",
              tab === ci && "border-primary bg-primary text-primary-foreground hover:bg-primary")}>
            {c.category}
            {inCat(ci) > 0 && (
              <span className={cn("grid min-w-5 place-items-center rounded-full px-1 text-xs font-medium", tab === ci ? "bg-primary-foreground text-primary" : "bg-primary text-primary-foreground")}>
                {inCat(ci)}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Every category stays in the form (hidden, not removed) so picks in other tabs are sent too. */}
      {SERVICE_MENU.map((c, ci) => (
        <div key={c.category} data-cat-idx={ci} role="tabpanel" hidden={tab !== ci} className="grid gap-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm text-muted-foreground">Tap what you offer, then set your price.</p>
            <Button type="button" variant="ghost" size="sm" onClick={() => selectAll(ci)}>Select all</Button>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {c.services.map(([name, mins], si) => {
              const key = `${ci}:${si}`, added = isOwned(ci, si), on = picked.has(key);
              return (
                <div key={key} className={cn("grid content-start gap-3 rounded-xl bg-card p-3 shadow-panel transition",
                  on ? "bg-primary/5 ring-2 ring-primary/70" : !added && "hover:shadow-raised", added && "bg-muted/50 shadow-none")}>
                  <button type="button" disabled={added} aria-pressed={on} onClick={() => toggle(key)} className="flex items-start gap-3 text-left disabled:cursor-default">
                    <span className={cn("mt-0.5 grid size-5 shrink-0 place-items-center rounded-md border bg-card",
                      on && "border-primary bg-primary text-primary-foreground", added && "border-transparent bg-muted-foreground/30 text-card")}>
                      {(on || added) && <Check className="size-3.5" strokeWidth={3} />}
                    </span>
                    <span className="grid">
                      <span className={cn("font-medium", added && "text-muted-foreground")}>{name}</span>
                      <span className="text-xs text-muted-foreground">{added ? "Already in your services" : `About ${mins} min`}</span>
                    </span>
                  </button>
                  {on && (
                    <div className="grid grid-cols-2 gap-2">
                      <input type="hidden" name="pick" value={key} />
                      <label className="grid gap-1 text-xs text-muted-foreground">
                        Minutes
                        <Input name={`min_${key}`} type="number" min={5} max={720} step={5} defaultValue={mins} required className="h-8 bg-card" />
                      </label>
                      <label className="grid gap-1 text-xs text-muted-foreground">
                        Price ({currency.trim()})
                        <Input name={`price_${key}`} type="number" inputMode="decimal" min={0} step={0.01} required={pricing} disabled={!pricing}
                          placeholder={pricing ? "e.g. 2500" : "Set later"} autoFocus={focus === key} className="h-8 bg-card" />
                      </label>
                    </div>
                  )}
                </div>
              );
            })}
            {own.filter((o) => o.ci === ci).map(({ key }) => (
              <div key={key} className="grid content-start gap-2 rounded-xl bg-primary/5 p-3 ring-2 ring-primary/70">
                <input type="hidden" name="own" value={key} />
                <div className="flex items-end gap-2">
                  <label className="grid flex-1 gap-1 text-xs text-muted-foreground">
                    Your service
                    <Input name={`own_name_${key}`} required maxLength={100} placeholder={`e.g. ${c.services[0][0]} special`} autoFocus className="h-8 bg-card" />
                  </label>
                  <Button type="button" variant="ghost" size="icon-sm" aria-label="Remove" onClick={() => setOwn((o) => o.filter((x) => x.key !== key))}><X /></Button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="grid gap-1 text-xs text-muted-foreground">
                    Minutes
                    <Input name={`own_min_${key}`} type="number" min={5} max={720} step={5} defaultValue={30} required className="h-8 bg-card" />
                  </label>
                  <label className="grid gap-1 text-xs text-muted-foreground">
                    Price ({currency.trim()})
                    <Input name={`own_price_${key}`} type="number" inputMode="decimal" min={0} step={0.01} required={pricing} disabled={!pricing}
                      placeholder={pricing ? "e.g. 2500" : "Set later"} className="h-8 bg-card" />
                  </label>
                </div>
              </div>
            ))}
            <button type="button" onClick={() => addOwn(ci)}
              className="flex min-h-16 items-center justify-center gap-2 rounded-xl border border-dashed p-3 text-sm text-muted-foreground transition-colors hover:border-primary/50 hover:bg-muted hover:text-foreground">
              <Plus className="size-4" /> Add your own {c.category.toLowerCase()} service
            </button>
          </div>

          {staff && (
            <fieldset className="grid gap-2 rounded-xl bg-muted/50 p-3 text-sm">
              <legend className="sr-only">Who does {c.category}</legend>
              <span className="font-medium">Who does {c.category.toLowerCase()} services?</span>
              {staff.length === 0 ? (
                <span className="text-muted-foreground">Add your team on the Staff page first; until someone does a service, it can&apos;t be booked.</span>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {staff.map((m) => (
                    <label key={m.value} className="flex cursor-pointer items-center gap-2 rounded-full border bg-card px-3 py-1 has-checked:border-primary has-checked:bg-primary/5">
                      <input type="checkbox" name={`staff_${ci}`} value={m.value} defaultChecked className="size-4 accent-primary" /> {m.label}
                    </label>
                  ))}
                </div>
              )}
            </fieldset>
          )}
        </div>
      ))}

      <div className="sticky bottom-0 -mx-4 -mb-4 flex flex-wrap items-center gap-3 rounded-b-lg border-t bg-card/95 px-4 py-3 backdrop-blur">
        <span className="text-sm">
          {total === 0 ? <span className="text-muted-foreground">Nothing selected yet</span> : <><span className="font-medium">{total}</span> selected</>}
        </span>
        {state?.error && <span role="alert" className="text-sm text-destructive">{state.error}</span>}
        {state?.ok && !pending && total === 0 && <span role="status" className="text-sm text-muted-foreground">{state.ok}</span>}
        <Button type="submit" className="ml-auto" disabled={pending || total === 0}>
          {pending ? "Adding…" : total ? `Add ${total} service${total === 1 ? "" : "s"}` : "Add services"}
        </Button>
      </div>
    </form>
  );
}
