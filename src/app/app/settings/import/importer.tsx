"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { parseCsv } from "@/lib/csv";
import { importRows, type ImportResult } from "./actions";
import { guessMapping, IMPORT_FIELDS, MAX_IMPORT_ROWS, type ImportKind } from "./fields";

const KINDS: { value: ImportKind; label: string }[] = [
  { value: "clients", label: "Clients" }, { value: "services", label: "Services" }, { value: "products", label: "Products" },
];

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

/** 1.09: CSV in the browser → column mapping → preview → dry run → import. The server checks every row again. */
export function Importer({ kinds }: { kinds: ImportKind[] }) {
  const [kind, setKind] = useState<ImportKind>(kinds[0]);
  const [file, setFile] = useState<{ name: string; header: string[]; rows: string[][] } | null>(null);
  const [map, setMap] = useState<Record<string, number>>({});
  const [result, setResult] = useState<ImportResult | null>(null);
  const [pending, start] = useTransition();
  const fields = IMPORT_FIELDS[kind];

  const load = async (f: File | undefined, k = kind) => {
    setResult(null);
    if (!f) return setFile(null);
    const [header = [], ...rows] = parseCsv(await f.text());
    setFile({ name: f.name, header, rows });
    setMap(guessMapping(k, header));
  };
  const mapped = (file?.rows ?? []).map((r) => Object.fromEntries(fields.map((f) => [f.key, map[f.key] >= 0 ? (r[map[f.key]] ?? "").trim() : ""])));
  const missing = fields.filter((f) => f.required && !(map[f.key] >= 0) && !(f.key === "name" && map.first >= 0));
  const run = (dry: boolean) => start(async () => setResult(await importRows(kind, mapped, dry)));
  const cols = [{ value: "-1", label: "— not in the file —" }, ...(file?.header ?? []).map((h, i) => ({ value: String(i), label: h || `Column ${i + 1}` }))];

  return (
    <div className="grid gap-6">
      <div className="grid gap-4 sm:grid-cols-2">
        <Pick label="What are you importing?" value={kind} options={KINDS.filter((k) => kinds.includes(k.value))}
          onChange={(v) => { setKind(v as ImportKind); setResult(null); if (file) setMap(guessMapping(v as ImportKind, file.header)); }} />
        <div className="grid gap-1">
          <Label htmlFor="file" className="text-sm">CSV file (first row = column names)</Label>
          <input id="file" type="file" accept=".csv,text/csv,text/plain" onChange={(e) => load(e.target.files?.[0])}
            className="h-9 text-sm text-muted-foreground file:mr-3 file:h-8 file:cursor-pointer file:rounded-lg file:border file:border-border file:bg-card file:shadow-[0_1px_2px_rgb(60_20_30/0.05)] file:px-3 file:text-sm file:font-medium file:text-foreground" />
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        From Excel or Google Sheets: File → Save as / Download → CSV. Up to {MAX_IMPORT_ROWS} rows at a time. Clients with an email or phone
        you already have, services with the same name, and products with the same name, SKU or barcode are skipped, never overwritten.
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
