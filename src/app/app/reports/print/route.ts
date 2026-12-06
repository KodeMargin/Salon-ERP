import type { NextRequest } from "next/server";
import { formatDate, formatDateTime } from "@/lib/format";
import { formatters, loadReport, NUMERIC } from "../data";

const esc = (v: unknown) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/**
 * 1.78 PDF: the report as a document made for paper, built on the server (same tab and filters as the page and the CSV),
 * and printed by the Print button through a hidden frame, or opened on its own and printed with Cmd/Ctrl+P.
 * A4 landscape, so wide tables keep every column; headers repeat on each page, rows never split, pages are numbered.
 */
export async function GET(req: NextRequest) {
  const { tenant, user, report, f, sections, kpis, staffName } = await loadReport(Object.fromEntries(req.nextUrl.searchParams));
  const { show, head, total, figure } = formatters(tenant.currency.trim());
  const period = f.from === f.to ? formatDate(f.from) : `${formatDate(f.from)} - ${formatDate(f.to)}`;
  const num = (kind?: string) => (NUMERIC.has(kind ?? "") ? ' class="n"' : "");

  const body = sections.map((s) => `
    <section>
      <h2>${esc(s.title)}</h2>
      ${s.note ? `<p class="note">${esc(s.note)}</p>` : ""}
      ${s.rows.length === 0 ? `<p class="empty">Nothing in this period.</p>` : `
      <table>
        <thead><tr>${s.cols.map((c) => `<th${num(c.kind)}>${esc(head(c))}</th>`).join("")}</tr></thead>
        <tbody>
          ${s.rows.map((r) => `<tr>${s.cols.map((c) => `<td${num(c.kind)}>${esc(show(c, r[c.key]))}</td>`).join("")}</tr>`).join("")}
          ${s.total && s.rows.length > 1 ? `<tr class="total">${s.cols.map((c, i) => `<td${i ? ' class="n"' : ""}>${esc(total(s, c, i))}</td>`).join("")}</tr>` : ""}
        </tbody>
      </table>`}
    </section>`).join("");

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<title>${esc(`${tenant.name} · ${report.label} report · ${period}`)}</title>
<style>
  @page { size: A4 landscape; margin: 12mm 12mm 14mm;
    @bottom-right { content: "Page " counter(page) " of " counter(pages); font: 8pt system-ui, sans-serif; color: #8a8178; } }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { margin: 0; font: 9pt/1.4 system-ui, -apple-system, "Segoe UI", sans-serif; color: #140f10; }
  @media screen { body { background: #f5f1ef; padding: 24px; } main { max-width: 297mm; margin: auto; background: #fff; padding: 12mm; box-shadow: 0 10px 28px -14px rgb(60 20 30 / .25); } }
  h1, h2, .figure { font-family: Georgia, "Times New Roman", serif; font-weight: 500; }
  header { display: flex; align-items: flex-end; gap: 16px; padding-bottom: 8px; border-bottom: 2px solid #6b1f2e; }
  header img { width: 40px; height: 40px; border-radius: 8px; object-fit: cover; }
  header .salon { color: #52494b; font-size: 10pt; }
  h1 { margin: 2px 0 0; font-size: 20pt; line-height: 1.1; }
  header .meta { margin-left: auto; text-align: right; color: #52494b; }
  header .meta strong { color: #140f10; font-size: 10pt; }
  .about { margin: 8px 0 12px; color: #52494b; }
  .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 6px; }
  .kpi { border: 1px solid #ebe5e4; border-radius: 6px; padding: 8px 10px; break-inside: avoid; }
  .kpi:first-child { background: #6b1f2e; border-color: #6b1f2e; color: #fbf6f5; }
  .kpi .label, .kpi .hint { font-size: 8pt; opacity: .75; }
  .figure { font-size: 16pt; line-height: 1.2; margin: 2px 0; }
  /* Each section starts clearly: a wide gap above it and a burgundy marker on its heading. */
  section { margin-top: 28px; }
  h2 { font-size: 13pt; line-height: 1.2; margin: 0 0 4px; padding-left: 8px; border-left: 3px solid #6b1f2e; break-after: avoid; }
  .note { margin: 0 0 8px; padding-left: 11px; color: #52494b; font-size: 8pt; break-after: avoid; }
  .empty { color: #52494b; font-style: italic; margin: 4px 0; }
  table { width: 100%; border-collapse: collapse; }
  thead { display: table-header-group; }
  tr { break-inside: avoid; }
  th { text-align: left; font-weight: 500; font-size: 8pt; color: #52494b; border-bottom: 1px solid #c3babb; padding: 4px 6px; }
  td { padding: 4px 6px; border-bottom: 1px solid #f0eae9; font-variant-numeric: tabular-nums; }
  .n { text-align: right; }
  tr.total td { font-weight: 600; border-top: 1px solid #c3babb; border-bottom: 0; background: #f6f1f0; }
  footer { margin-top: 28px; color: #8a8178; font-size: 8pt; }
</style></head>
<body><main>
  <header>
    ${tenant.logoUrl ? `<img src="${esc(tenant.logoUrl)}" alt="">` : ""}
    <div><div class="salon">${esc(tenant.name)}</div><h1>${esc(report.label)} report</h1></div>
    <div class="meta"><strong>${esc(period)}</strong>${staffName ? `<br>Staff: ${esc(staffName)}` : ""}</div>
  </header>
  <p class="about">${esc(report.about)}</p>
  <div class="kpis">
    ${kpis.map((k) => `<div class="kpi"><div class="label">${esc(k.label)}</div><div class="figure">${esc(figure(k))}</div>${k.hint ? `<div class="hint">${esc(k.hint)}</div>` : ""}</div>`).join("")}
  </div>
  ${body}
  <footer>Printed ${esc(formatDateTime(new Date(), tenant.timezone))} by ${esc(user.name || user.email)}.</footer>
</main></body></html>`;

  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store" } });
}
