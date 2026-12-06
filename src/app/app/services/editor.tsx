"use client";

import { ChevronDown, ChevronUp, Search, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useActionState, useContext, useEffect, useState, type ReactNode } from "react";
import { cn } from "cn";
import type { FormState } from "@/components/action-form";
import { DialogDone } from "@/components/form-dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { moveCategory, moveService } from "./actions";

/** A slide-over editor opened by its trigger; a successful ActionForm inside closes it (DialogDone), like FormDialog. */
export function EditSheet({ label, className, title, description, wide, children }: {
  label: ReactNode;
  className: string;
  title: string;
  description?: ReactNode;
  wide?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger className={className}>{label}</SheetTrigger>
      <SheetContent className={cn("w-full gap-0 overflow-y-auto", wide ? "data-[side=right]:sm:max-w-3xl" : "data-[side=right]:sm:max-w-lg")}>
        <SheetHeader className="sticky top-0 z-10 border-b bg-popover p-5 pr-12">
          <SheetTitle className="text-xl">{title}</SheetTitle>
          {description && <SheetDescription>{description}</SheetDescription>}
        </SheetHeader>
        <div className="grid gap-6 p-5">
          <DialogDone.Provider value={() => setOpen(false)}>{children}</DialogDone.Provider>
        </div>
      </SheetContent>
    </Sheet>
  );
}

/** Delete in two steps (a slip of the finger shouldn't lose a service); closes the editor once done. */
export function ConfirmDelete({ action, what }: { action: () => Promise<FormState>; what: string }) {
  const [asking, setAsking] = useState(false);
  const [state, run, pending] = useActionState(action, undefined);
  const done = useContext(DialogDone);
  useEffect(() => { if (state?.ok && done) done(); }, [state, done]);
  return (
    <div className="grid gap-2 border-t pt-5">
      {!asking ? (
        <Button type="button" variant="ghost" className="justify-self-start text-destructive hover:text-destructive" onClick={() => setAsking(true)}>
          Delete {what}
        </Button>
      ) : (
        <form action={run} className="flex flex-wrap items-center gap-2 rounded-xl bg-destructive/5 p-3">
          <span className="mr-auto text-sm">Delete this {what}? This can&apos;t be undone.</span>
          <Button type="button" variant="ghost" onClick={() => setAsking(false)}>Keep it</Button>
          <Button type="submit" variant="destructive" disabled={pending}>{pending ? "Deleting…" : "Delete"}</Button>
        </form>
      )}
      {state?.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
    </div>
  );
}

export type Row = { id: string; name: string; text: string; hidden: boolean; addon: boolean; unassigned: boolean; node: ReactNode };
export type Group = { id: string | null; name: string; rows: Row[] };
type Filter = "all" | "unassigned" | "hidden" | "addon";

/** The service list: search, filter chips, a banner for services nobody can be booked for, and an explicit reorder mode. */
export function ServiceList({ groups, manage, teamEmpty }: { groups: Group[]; manage: boolean; teamEmpty: boolean }) {
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [sorting, setSorting] = useState(false);
  const all = groups.flatMap((g) => g.rows);
  const count = (f: Filter) => all.filter((r) => f === "all" || r[f]).length;
  const needle = q.trim().toLowerCase();
  const shown = groups
    .map((g) => ({ ...g, rows: g.rows.filter((r) => (filter === "all" || r[filter]) && (!needle || r.text.includes(needle) || g.name.toLowerCase().includes(needle))) }))
    .filter((g) => g.rows.length);
  const ordering = sorting && !needle && filter === "all";
  const chips: [Filter, string][] = [["all", "All"], ["unassigned", "Not bookable"], ["hidden", "Hidden"], ["addon", "Add-ons"]];
  const categories = groups.filter((g) => g.id);

  return (
    <div className="grid gap-4">
      {teamEmpty ? (
        <Notice>
          Customers can&apos;t book anything yet: there&apos;s nobody on your team to do the services.
          <Link href="/app/staff" className={buttonVariants({ size: "sm", className: "shrink-0" })}>Add staff</Link>
        </Notice>
      ) : count("unassigned") > 0 && (
        <Notice>
          {count("unassigned") === 1 ? "1 service has" : `${count("unassigned")} services have`} nobody assigned, so customers can&apos;t book {count("unassigned") === 1 ? "it" : "them"}.
          {filter !== "unassigned" && <Button size="sm" variant="outline" className="shrink-0" onClick={() => { setFilter("unassigned"); setSorting(false); }}>Show</Button>}
        </Notice>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-48 flex-1 sm:max-w-xs">
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search services" aria-label="Search services" className="pl-8" />
        </div>
        <div role="group" aria-label="Filter" className="flex flex-wrap gap-1.5">
          {chips.filter(([f]) => f === "all" || count(f) > 0).map(([f, label]) => (
            <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}
              className="rounded-full border px-3 py-1 text-sm text-muted-foreground transition-colors hover:text-foreground aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-background">
              {label} <span className="tabular-nums opacity-70">{count(f)}</span>
            </button>
          ))}
        </div>
        {manage && all.length > 1 && (
          <Button variant={sorting ? "default" : "ghost"} size="sm" className="ml-auto" onClick={() => { setSorting(!sorting); setQ(""); setFilter("all"); }}>
            {sorting ? "Done" : "Change order"}
          </Button>
        )}
      </div>
      {ordering && <p className="-mt-2 text-sm text-muted-foreground">Use the arrows to move categories and services. The booking page shows them in this order.</p>}

      {shown.length === 0 && (
        <p className="rounded-2xl bg-muted p-6 text-center text-muted-foreground">
          {needle ? `No services match “${q.trim()}”.` : "Nothing here."}{" "}
          <button type="button" className="underline" onClick={() => { setQ(""); setFilter("all"); }}>Show all</button>
        </p>
      )}

      {shown.map((g) => {
        const ci = categories.findIndex((k) => k.id === g.id);
        return (
          <section key={g.id ?? ""} className="grid gap-2">
            <div className="flex items-center gap-2">
              <h2 className="font-heading text-xl">{g.name}</h2>
              <span className="text-sm text-muted-foreground tabular-nums">{g.rows.length}</span>
              {ordering && g.id && categories.length > 1 && (
                <span className="ml-auto flex gap-1">
                  <Move action={moveCategory.bind(null, g.id, "up")} disabled={ci === 0} label={`Move ${g.name} up`} up />
                  <Move action={moveCategory.bind(null, g.id, "down")} disabled={ci === categories.length - 1} label={`Move ${g.name} down`} />
                </span>
              )}
            </div>
            <ul className="divide-y overflow-hidden rounded-xl border bg-card">
              {g.rows.map((r, i) => (
                <li key={r.id} className="flex items-center">
                  <div className="min-w-0 flex-1">{r.node}</div>
                  {ordering && (
                    <span className="flex gap-1 pr-3">
                      <Move action={moveService.bind(null, r.id, "up")} disabled={i === 0} label={`Move ${r.name} up`} up />
                      <Move action={moveService.bind(null, r.id, "down")} disabled={i === g.rows.length - 1} label={`Move ${r.name} down`} />
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return (
    <div role="status" className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-300/60 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-100">
      <TriangleAlert aria-hidden className="size-4" />
      <span className="flex flex-1 flex-wrap items-center justify-between gap-3">{children}</span>
    </div>
  );
}

function Move({ action, disabled, label, up }: { action: () => Promise<void>; disabled: boolean; label: string; up?: boolean }) {
  return (
    <form action={action}>
      <Button type="submit" variant="outline" size="icon-sm" disabled={disabled} aria-label={label}>{up ? <ChevronUp /> : <ChevronDown />}</Button>
    </form>
  );
}
