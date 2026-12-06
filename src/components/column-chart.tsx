/**
 * Single-series column chart in plain HTML/CSS (server-rendered, no chart library).
 * Per the dataviz rules: neutral columns with the latest month in the brand rose, columns ≤24px with a 4px rounded top and square base on one baseline,
 * recessive axis, values printed only on the latest and the highest column, a hover/focus tooltip on
 * every column, and a table view for screen readers and exact numbers.
 */
export function ColumnChart({ title, data, height = 160, unit = "Month", highlight = "last", table = true }: {
  title: string;
  /** tick: the axis label (default: the label's first 3 letters). */
  data: { label: string; value: number; display: string; tick?: string }[];
  height?: number;
  /** The table view's first column heading. */
  unit?: string;
  /** Which column gets the brand colour: the latest (a running series), or the highest (a closed period). */
  highlight?: "last" | "peak";
  /** false when the page already shows the same numbers in a table right below. */
  table?: boolean;
}) {
  const max = Math.max(...data.map((d) => d.value), 0);
  const peak = data.findIndex((d) => d.value === max && max > 0);
  const last = data.length - 1;
  const lit = highlight === "peak" ? peak : last;
  // About ten axis labels whatever the length, counted back from the latest column (12 months: every other one).
  const every = Math.max(1, Math.ceil(data.length / 10));

  return (
    <figure className="grid gap-3">
      <div className="flex items-end gap-0.5 border-b border-border" style={{ height }} role="img" aria-label={`${title}: column chart, table below`}>
        {data.map((d, i) => (
          <div key={d.label} tabIndex={0} aria-label={`${d.label}: ${d.display}`}
            className="group relative flex h-full flex-1 flex-col items-center justify-end outline-none">
            {(i === peak || i === last) && d.value > 0 && <span className="pb-1 text-xs text-foreground tabular-nums">{d.display}</span>}
            <span className={`w-full max-w-6 rounded-t transition-opacity group-hover:opacity-80 group-focus-visible:opacity-80 ${i === lit ? "bg-brand" : "bg-foreground/20"}`}
              style={{ height: max ? `${(d.value / max) * (height - 22)}px` : 0, minHeight: d.value > 0 ? 2 : 0 }} />
            <span className="pointer-events-none absolute bottom-full z-10 mb-1 hidden rounded-lg bg-foreground px-2 py-1 text-xs whitespace-nowrap text-background shadow-md group-hover:block group-focus-visible:block">
              {d.label}: {d.display}
            </span>
          </div>
        ))}
      </div>
      <div className="flex gap-0.5 text-xs text-muted-foreground" aria-hidden>
        {data.map((d, i) => <span key={d.label} className="flex-1 text-center whitespace-nowrap">{(last - i) % every === 0 ? d.tick ?? d.label.slice(0, 3) : ""}</span>)}
      </div>
      {table && <details className="text-sm">
        <summary className="cursor-pointer text-xs text-muted-foreground">Show as table</summary>
        <table className="mt-2 w-full text-left text-xs">
          <caption className="sr-only">{title}</caption>
          <thead><tr><th className="py-1 font-medium">{unit}</th><th className="py-1 text-right font-medium">Value</th></tr></thead>
          <tbody>{data.map((d) => <tr key={d.label} className="border-t"><td className="py-1">{d.label}</td><td className="py-1 text-right">{d.display}</td></tr>)}</tbody>
        </table>
      </details>}
    </figure>
  );
}
