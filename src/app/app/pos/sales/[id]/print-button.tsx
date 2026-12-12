"use client";

import { Printer } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

/** Loads `href` in a zero-sized frame and prints it there, so the dialog opens over the page the user is on. */
function printFrame(href: string, loaded?: () => void) {
  document.querySelector("iframe[data-print]")?.remove();
  const frame = document.createElement("iframe");
  frame.dataset.print = "";
  frame.title = "Print preview";
  // Zero-sized rather than hidden: some browsers print a display:none or invisible frame blank.
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    loaded?.();
  };
  const timer = window.setTimeout(finish, 15000);
  frame.onload = () => {
    // Let the iframe's own `load` listener (e.g. thermal roll height measurement) run before opening print.
    window.setTimeout(() => {
      finish();
      frame.contentWindow?.print();
    }, 0);
  };
  frame.onerror = finish;
  frame.src = href;
  document.body.append(frame);
}

/**
 * Prints this page, or with `href` a document made for paper (reports/print, a sale's receipt). auto: print once on
 * arrival (Sales' Print button links to ?print=1), then drop the flag so a reload doesn't print again.
 */
export function PrintButton({ href, auto }: { href?: string; auto?: boolean }) {
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const url = new URL(location.href);
    if (!auto || !url.searchParams.has("print")) return; // the flag goes on the first run: one dialog, even when React runs this twice
    url.searchParams.delete("print");
    history.replaceState(history.state, "", url);
    if (href) printFrame(href);
    else window.print();
  }, [auto, href]);
  const print = () => {
    if (!href) return window.print();
    setBusy(true);
    printFrame(href, () => setBusy(false));
  };
  return <Button type="button" variant="outline" disabled={busy} onClick={print}><Printer /> {busy ? "Preparing…" : "Print"}</Button>;
}
