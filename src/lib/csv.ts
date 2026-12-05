// CSV downloads. No imports: `node --test` loads this file directly.

/** Quoted CSV cell; a leading = + - @ gets a ' so spreadsheet apps don't run it as a formula (E.164 phones are safe). */
export const cell = (v: unknown) => {
  const s = v == null ? "" : String(v);
  return `"${(/^[=+\-@\t\r]/.test(s) && !/^\+\d+$/.test(s) ? `'${s}` : s).replaceAll('"', '""')}"`;
};

/** A CSV attachment: BOM so Excel reads UTF-8 names, CRLF lines, never cached. */
export function csvResponse(filename: string, rows: unknown[][]) {
  return new Response(`﻿${rows.map((r) => r.map(cell).join(",")).join("\r\n")}\r\n`, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${filename}"`,
      "cache-control": "private, no-store",
    },
  });
}

/**
 * CSV text → rows of cells (1.09 import). Quotes, "" escapes, newlines inside quotes, CRLF and a BOM are handled;
 * the delimiter is whichever of , ; or tab the header line uses most (Excel in many locales saves with ;).
 */
export function parseCsv(text: string): string[][] {
  const s = text.replace(/^﻿/, "");
  const head = s.slice(0, s.search(/\r?\n|$/));
  const d = [",", ";", "\t"].map((c) => [c, head.split(c).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === d) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}
