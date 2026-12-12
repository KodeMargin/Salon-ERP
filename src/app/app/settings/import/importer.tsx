"use client";

import { type ReactNode, useState, useTransition } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cell, parseCsv } from "@/lib/csv";
import { importRows, type ImportResult } from "./actions";
import { guessMapping, IMPORT_FIELDS, MAX_IMPORT_ROWS, templateHeader, type ImportKind } from "./fields";

const ONE: Record<ImportKind, string> = { clients: "client", services: "service", products: "product", staff: "staff member" };
const DUPES: Record<ImportKind, string> = {
  clients: "Clients with an email you already have (or the same name and phone)",
  services: "Services with a name you already have",
  products: "Products with a name, SKU or barcode you already have",
  staff: "Staff with a name, email or phone you already have",
};

function Pick({ label, value, options, onChange }: { label: string; value: string; options: { value: string; label: string }[]; onChange: (v: string) => void }) {
  return (
    <div className="grid gap-1">
      <Label className="text-sm">{label}</Label>
      <Select items={options} value={value} onValueChange={(v) => onChange(String(v))}>
        <SelectTrigger aria-label={label} className="h-9 w-full rounded-lg bg-card px-3 text-sm"><SelectValue /></SelectTrigger>
        <SelectContent className="rounded-xl p-1" alignItemWithTrigger={false}>
          {options.map((o) => <SelectItem key={o.value} value={o.value} className="py-1.5">{o.label}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <li className="grid content-start gap-2 rounded-xl border bg-card p-4">
      <p className="flex items-center gap-2 font-medium">
        <span className="grid size-6 place-items-center rounded-full bg-primary text-xs text-primary-foreground">{n}</span>{title}
      </p>
      {children}
    </li>
  );
}

/** 1.09: CSV in the browser → column mapping → preview → dry run → import. The server checks every row again. */
export function Importer({ kind }: { kind: ImportKind }) {
  const [file, setFile] = useState<{ name: string; header: string[]; rows: string[][] } | null>(null);
  const [map, setMap] = useState<Record<string, number>>({});
  const [result, setResult] = useState<ImportResult | null>(null);
  const [pending, start] = useTransition();
  const fields = IMPORT_FIELDS[kind];

  const load = async (f: File | undefined) => {
    setResult(null);
    if (!f) return setFile(null);
    const [header = [], ...rows] = parseCsv(await f.text());
    setFile({ name: f.name, header, rows });
    setMap(guessMapping(kind, header));
  };
  const mapped = (file?.rows ?? []).map((r) => Object.fromEntries(fields.map((f) => [f.key, map[f.key] >= 0 ? (r[map[f.key]] ?? "").trim() : ""])));
  const missing = fields.filter((f) => f.required && !(map[f.key] >= 0) && !(f.key === "name" && map.first >= 0));
  const run = (dry: boolean) => start(async () => setResult(await importRows(kind, mapped, dry)));
  const cols = [{ value: "-1", label: "- not in the file -" }, ...(file?.header ?? []).map((h, i) => ({ value: String(i), label: h || `Column ${i + 1}` }))];
  const template = templateHeader(kind).map(cell).join(",");

  return (
    <div className="grid gap-6">
      <ol className="grid gap-4 text-sm sm:grid-cols-3">
        <Step n={1} title="Download the template">
          <a href={`data:text/csv;charset=utf-8,${encodeURIComponent(`\uFEFF${template}\r\n`)}`} download={`${kind}-template.csv`}
            className={buttonVariants({ variant: "outline", className: "w-fit" })}>Download {ONE[kind]} template</a>
        </Step>
        <Step n={2} title="Fill it in">
          <p className="text-muted-foreground">
            One row per {ONE[kind]} in Excel or Google Sheets. Keep the first row as it is; columns marked * are required.
            Save as CSV. Up to {MAX_IMPORT_ROWS} rows at a time.
          </p>
        </Step>
        <Step n={3} title="Upload it">
          <input aria-label={`CSV file of ${kind}`} type="file" accept=".csv,text/csv,text/plain" onChange={(e) => load(e.target.files?.[0])}
            className="h-9 text-sm text-muted-foreground file:mr-3 file:h-8 file:cursor-pointer file:rounded-lg file:border file:border-border file:bg-card file:shadow-[0_1px_2px_rgb(60_20_30/0.05)] file:px-3 file:text-sm file:font-medium file:text-foreground" />
        </Step>
      </ol>
      <p className="text-xs text-muted-foreground">
        {DUPES[kind]} are skipped, never overwritten. Check (dry run) first to see what would happen.
        {kind === "staff" && " Staff over your plan's limit are skipped too. After importing, set each person's hours and services."}
      </p>

      {file && <>
        <section className="grid gap-3">
          <h2 className="font-medium">Match the columns <span className="font-normal text-muted-foreground">· {file.rows.length} rows in {file.name}</span></h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {fields.map((f) => (
              <Pick key={`${kind}${f.key}`} label={`${f.label}${f.required ? " *" : ""}`} value={String(map[f.key] ?? -1)} options={cols}
                onChange={(v) => { setMap({ ...map, [f.key]: Number(v) }); setResult(null); }} />
            ))}
          </div>
        </section>

        <section className="grid gap-2">
          <h2 className="font-medium">Preview (first 5 rows)</h2>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader><TableRow><TableHead>Row</TableHead>{fields.filter((f) => map[f.key] >= 0).map((f) => <TableHead key={f.key}>{f.label.replace(/ \(.*/, "")}</TableHead>)}</TableRow></TableHeader>
              <TableBody>
                {mapped.slice(0, 5).map((r, i) => (
                  <TableRow key={i}><TableCell>{i + 2}</TableCell>{fields.filter((f) => map[f.key] >= 0).map((f) => <TableCell key={f.key} className="max-w-48 truncate">{r[f.key]}</TableCell>)}</TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </section>

        {missing.length > 0 && <p role="alert" className="text-sm text-destructive">Pick a column for: {missing.map((f) => f.label).join(", ")}.</p>}
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={pending || missing.length > 0} onClick={() => run(true)}>{pending ? "Please wait…" : "Check (dry run)"}</Button>
          <Button disabled={pending || missing.length > 0} onClick={() => run(false)}>{pending ? "Please wait…" : `Import ${file.rows.length} rows`}</Button>
        </div>
      </>}

      {result && (
        <section role="status" className="grid gap-2 rounded-xl bg-muted/50 p-4 text-sm">
          {result.error ? <p className="text-destructive">{result.error}</p> : <>
            <p className="font-medium">
              {result.dryRun ? `Dry run: ${result.created} would be imported` : `Imported ${result.created}`}
              {result.skipped!.length ? `, ${result.skipped!.length} skipped` : ""}.{result.dryRun ? " Nothing was saved." : ""}
            </p>
            {result.skipped!.length > 0 && (
              <ul className="grid max-h-64 gap-0.5 overflow-y-auto text-muted-foreground">
                {result.skipped!.slice(0, 200).map((s) => <li key={s.row}>Row {s.row}: {s.reason}</li>)}
              </ul>
            )}
          </>}
        </section>
      )}
    </div>
  );
}
