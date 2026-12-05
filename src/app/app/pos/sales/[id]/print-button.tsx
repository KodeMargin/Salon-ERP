"use client";

import { Printer } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";

/**
 * Prints this page, or with `href` a document made for paper (e.g. reports/print): loaded in a hidden frame and
 * printed from there, so the print dialog opens over the page the user is on.
 */
export function PrintButton({ href }: { href?: string }) {
  const [busy, setBusy] = useState(false);
  const print = () => {
    if (!href) return window.print();
    document.querySelector("iframe[data-print]")?.remove();
    const frame = document.createElement("iframe");
    frame.dataset.print = "";
    frame.title = "Print preview";
    // Zero-sized rather than hidden: some browsers print a display:none or invisible frame blank.
    frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
    frame.onload = () => { setBusy(false); frame.contentWindow?.print(); };
    frame.src = href;
    setBusy(true);
    document.body.append(frame);
  };
  return <Button type="button" variant="outline" disabled={busy} onClick={print}><Printer /> {busy ? "Preparing…" : "Print"}</Button>;
}
