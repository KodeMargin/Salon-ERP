"use client";

import { createContext, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

/** Set inside a FormDialog: ActionForm calls it after a successful submit, so the dialog closes itself. */
export const DialogDone = createContext<(() => void) | null>(null);

/** A button that opens a form in a modal (the console never sends you to a separate page for a form). */
export function FormDialog({ label, title, description, variant = "default", size = "default", className, children }: {
  label: ReactNode;
  title: string;
  description?: ReactNode;
  variant?: "default" | "outline" | "ghost" | "destructive" | "secondary";
  size?: "default" | "sm";
  className?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button variant={variant} size={size} className={className} />}>{label}</DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] gap-5 overflow-y-auto rounded-2xl p-6 sm:max-w-lg">
        <div className="grid gap-1 pr-8">
          <DialogTitle className="text-2xl font-medium">{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </div>
        <DialogDone.Provider value={() => setOpen(false)}>{children}</DialogDone.Provider>
      </DialogContent>
    </Dialog>
  );
}
