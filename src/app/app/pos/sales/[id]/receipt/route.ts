import { z } from "zod";
import { requireFeaturePermission } from "@/lib/auth/server";
import { withUser } from "@/lib/db";
import { receiptHtml } from "@/lib/email";
import { loadSale, toReceipt } from "../../data";

/**
 * Per paper (Settings → Receipt): the sheet, the printable width, and the receipt's text size so a line still fits.
 * Rolls are exactly as long as the receipt: `size: 80mm auto` is invalid CSS (browsers drop it and print A4), so once
 * the logo has loaded the script measures the receipt and sets the height. A roll printer then cuts right after it.
 */
const PAPER = {
  "80mm": { roll: "80mm", css: "body { width: 80mm; padding: 4mm; } body > div { max-width: none !important; }" },
  "58mm": { roll: "58mm", css: "body { width: 58mm; padding: 3mm; } body > div { max-width: none !important; font-size: 10px !important; }" },
  a4: { roll: null, css: "@page { size: A4; margin: 15mm; } body > div { max-width: 110mm !important; font-size: 13px !important; }" },
} as const;

/** 1.49: the receipt alone, as a document for the salon's printer, printed by the sale's Print button through a hidden frame. */
export async function GET(_: Request, ctx: RouteContext<"/app/pos/sales/[id]/receipt">) {
  const { user, tenant } = await requireFeaturePermission("pos", "sales:view");
  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return new Response("Not found", { status: 404 });
  const s = await withUser(user.id, (c) => loadSale(c, tenant.id, id));
  if (!s) return new Response("Not found", { status: 404 });
  const paper = PAPER[s.receipt_paper as keyof typeof PAPER] ?? PAPER["80mm"];

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<title>Invoice ${s.number}</title>
<style>
  ${paper.roll ? `@page { size: ${paper.roll} 297mm; margin: 0; }` : ""}
  * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  html, body { margin: 0; background: #fff; }
  body { box-sizing: border-box; }
  ${paper.css}
</style></head>
<body>${receiptHtml(toReceipt(s))}
${paper.roll ? `<script>
  addEventListener("load", () => {
    const mm = Math.ceil(document.body.getBoundingClientRect().height * 25.4 / 96) + 1;
    const page = document.createElement("style");
    page.textContent = "@page { size: ${paper.roll} " + mm + "mm; margin: 0; }";
    document.head.append(page);
  });
</script>` : ""}
</body></html>`;
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store" } });
}
