"use client";

import { Search } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Input } from "@/components/ui/input";

export type Person = { id: string; text: string; roleId: string; node: ReactNode };

/** The team as one slim row each, with a search and a filter per role (only roles someone has). */
export function PeopleList({ people, roles }: { people: Person[]; roles: { id: string; name: string }[] }) {
  const [q, setQ] = useState("");
  const [role, setRole] = useState<string | null>(null);
  const needle = q.trim().toLowerCase();
  const shown = people.filter((p) => (!role || p.roleId === role) && (!needle || p.text.includes(needle)));
  const count = (id: string) => people.filter((p) => p.roleId === id).length;
  const chip = "rounded-full border px-3 py-1 text-sm text-muted-foreground transition-colors hover:text-foreground aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-background";

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-48 flex-1 sm:max-w-xs">
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or email" aria-label="Search the team" className="pl-8" />
        </div>
        <div role="group" aria-label="Filter by role" className="flex flex-wrap gap-1.5">
          <button type="button" aria-pressed={!role} onClick={() => setRole(null)} className={chip}>All <span className="tabular-nums opacity-70">{people.length}</span></button>
          {roles.filter((r) => count(r.id)).map((r) => (
            <button key={r.id} type="button" aria-pressed={role === r.id} onClick={() => setRole(r.id)} className={chip}>
              {r.name} <span className="tabular-nums opacity-70">{count(r.id)}</span>
            </button>
          ))}
        </div>
      </div>
      {shown.length ? (
        <ul className="divide-y overflow-hidden rounded-xl border">{shown.map((p) => <li key={p.id}>{p.node}</li>)}</ul>
      ) : (
        <p className="rounded-2xl bg-muted p-6 text-center text-muted-foreground">
          Nobody matches. <button type="button" className="underline" onClick={() => { setQ(""); setRole(null); }}>Show everyone</button>
        </p>
      )}
    </div>
  );
}
