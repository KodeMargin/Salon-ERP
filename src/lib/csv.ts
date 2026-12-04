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
