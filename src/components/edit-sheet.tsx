"use client";

import { useActionState, useContext, useEffect, useState, type ReactNode } from "react";
import { cn } from "cn";
import type { FormState } from "@/components/action-form";
import { DialogDone } from "@/components/form-dialog";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

/** A slide-over editor opened by its trigger; a successful ActionForm inside closes it (DialogDone), like FormDialog. */
export function EditSheet({ label, className, title, description, wide, stay, children }: {
  label: ReactNode;
  className: string;
  title: string;
  description?: ReactNode;
  wide?: boolean;
  /** Stay open after a successful save, e.g. to show an invite link. */
  stay?: boolean;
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
          <DialogDone.Provider value={stay ? null : () => setOpen(false)}>{children}</DialogDone.Provider>
        </div>
      </SheetContent>
    </Sheet>
  );
}

/**
 * Delete (or remove) in two steps, so a slip of the finger loses nothing; closes the editor once done.
 * verb: "Delete" (default) or e.g. "Remove"; what: "service", "Ishara from the salon".
 */
export function ConfirmDelete({ action, what, verb = "Delete", note = "This can't be undone." }: {
  action: () => Promise<FormState>; what: string; verb?: string; note?: string;
}) {
  const [asking, setAsking] = useState(false);
  const [state, run, pending] = useActionState(action, undefined);
  const done = useContext(DialogDone);
  useEffect(() => { if (state?.ok && done) done(); }, [state, done]);
  return (
    <div className="grid gap-2 border-t pt-5">
      {!asking ? (
        <Button type="button" variant="ghost" className="justify-self-start text-destructive hover:text-destructive" onClick={() => setAsking(true)}>
          {verb} {what}
        </Button>
      ) : (
        <form action={run} className="flex flex-wrap items-center gap-2 rounded-xl bg-destructive/5 p-3">
          <span className="mr-auto text-sm">{verb} {what}? {note}</span>
          <Button type="button" variant="ghost" onClick={() => setAsking(false)}>Keep it</Button>
          <Button type="submit" variant="destructive" disabled={pending}>{pending ? "Please wait…" : verb}</Button>
        </form>
      )}
      {state?.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
    </div>
  );
}
