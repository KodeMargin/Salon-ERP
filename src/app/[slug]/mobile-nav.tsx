"use client";

import { Menu, X } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

/** Mobile and tablet section menu for the booking page header (hidden at lg+ where the inline nav shows). */
export function MobileNav({ items, home, floating }: {
  items: { id: string; label: string }[];
  home: string;
  floating: boolean;
}) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [open]);

  if (!items.length) return null;

  return (
    <div className="lg:hidden">
      <button
        type="button"
        aria-expanded={open}
        aria-label={open ? "Close menu" : "Open menu"}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "grid size-10 shrink-0 place-items-center text-foreground transition-colors hover:bg-muted/80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
          floating ? "rounded-full" : "rounded-lg",
        )}
      >
        {open ? <X aria-hidden className="size-5" /> : <Menu aria-hidden className="size-5" />}
      </button>

      {open && (
        <>
          <div aria-hidden className="fixed inset-0 z-20 bg-black/20 backdrop-blur-[2px]" onClick={() => setOpen(false)} />
          <nav
            aria-label="Sections"
            className={cn(
              "absolute z-30 grid gap-1 text-sm shadow-raised backdrop-blur-md",
              floating
                ? "inset-x-3 top-full mt-2 rounded-2xl bg-background/95 p-2.5 ring-1 ring-foreground/10 md:inset-x-6"
                : "inset-x-0 top-full border-b border-border bg-background/95 px-4 py-3 sm:px-6",
            )}
          >
            {items.map((n) => (
              <a
                key={n.id}
                href={`${home}#${n.id}`}
                onClick={() => setOpen(false)}
                className="flex min-h-11 items-center rounded-xl px-3.5 py-2.5 font-medium text-foreground/80 transition-colors hover:bg-muted hover:text-foreground"
              >
                {n.label}
              </a>
            ))}
          </nav>
        </>
      )}
    </div>
  );
}
