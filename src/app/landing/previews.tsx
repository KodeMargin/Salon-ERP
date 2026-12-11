import { Calendar, Check, Lock, Link2, Receipt } from "lucide-react";

/** Chapter 01 visual: a salon's own public booking confirmation & self-service manage view. */
export function BookingPreview() {
  return (
    <div className="overflow-hidden rounded-2xl border border-[#140f10]/10 bg-white shadow-[0_16px_40px_-20px_rgba(20,15,16,0.14),0_1px_3px_rgba(20,15,16,0.04)]">
      {/* Browser address bar */}
      <div className="flex items-center justify-between gap-3 border-b border-[#140f10]/8 bg-[#faf7f6] px-4 py-2.5 text-xs text-[#786d70]">
        <div className="flex items-center gap-1.5" aria-hidden="true">
          <span className="size-2 rounded-full bg-[#140f10]/15" />
          <span className="size-2 rounded-full bg-[#140f10]/15" />
          <span className="size-2 rounded-full bg-[#140f10]/15" />
        </div>
        <span className="truncate font-mono text-xs text-[#52494b]">your-salon/booking</span>
        <span className="w-8" aria-hidden="true" />
      </div>

      <div className="grid gap-5 p-6 sm:p-7">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs text-[#786d70]">Your salon name</p>
            <h3 className="mt-1 text-2xl font-medium tracking-[-0.015em] text-[#140f10]">Appointment confirmed</h3>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-md bg-[#f5f1ef] px-2.5 py-1 text-xs font-medium text-[#140f10]">
            <Check className="size-3.5 text-[#6b1f2e]" strokeWidth={1.75} />
            Confirmed
          </span>
        </div>

        <dl className="divide-y divide-[#140f10]/8 border-y border-[#140f10]/8 text-sm">
          <div className="grid grid-cols-[96px_minmax(0,1fr)] gap-3 py-3">
            <dt className="text-[#786d70]">Service</dt>
            <dd className="font-medium text-[#140f10] tabular-nums">Balayage &amp; Gloss · 2h 30m</dd>
          </div>
          <div className="grid grid-cols-[96px_minmax(0,1fr)] gap-3 py-3">
            <dt className="text-[#786d70]">Stylist</dt>
            <dd className="text-[#140f10]">Senior colourist (chosen by client)</dd>
          </div>
          <div className="grid grid-cols-[96px_minmax(0,1fr)] gap-3 py-3">
            <dt className="text-[#786d70]">Reminders</dt>
            <dd className="text-[#52494b]">Branded confirmation email with .ics invite and timed reminders</dd>
          </div>
          <div className="grid grid-cols-[96px_minmax(0,1fr)] gap-3 py-3">
            <dt className="text-[#786d70]">Policy</dt>
            <dd className="text-[#52494b]">Self-service reschedule or cancel online up to your cut-off window</dd>
          </div>
        </dl>

        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex h-9 items-center gap-2 rounded-lg bg-[#6b1f2e] px-3.5 text-sm font-medium text-[#fbf6f5]">
            <Calendar className="size-4" strokeWidth={1.5} />
            Add to calendar (.ics)
          </span>
          <span className="inline-flex h-9 items-center rounded-lg border border-[#140f10]/12 bg-white px-3.5 text-sm text-[#140f10]">
            Reschedule
          </span>
          <span className="px-2 text-sm text-[#786d70]">Cancel visit</span>
        </div>
      </div>
    </div>
  );
}

/** Chapter 02 visual: colour formula structure + private client details link (no dummy personal data). */
export function ClientRecordPreview() {
  const formulaRows = [
    { visit: "Visit 03", mix: "Permanent base + cool tone", ratio: "1 : 1.5", dev: "20 vol", min: "35 min" },
    { visit: "Visit 02", mix: "Demi-permanent gloss", ratio: "1 : 2", dev: "Pastel", min: "12 min" },
    { visit: "Visit 01", mix: "Root blend + lowlights", ratio: "1 : 1.5", dev: "20 vol", min: "30 min" },
  ];

  const formFields = [
    { label: "Birthday", type: "Date picker" },
    { label: "Favourite stylist", type: "Salon staff dropdown" },
    { label: "Drink preference", type: "Optional note" },
    { label: "Allergies & sensitivities", type: "Encrypted on save" },
  ];

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
      {/* Left: Formula & encrypted safety record */}
      <div className="flex flex-col justify-between rounded-2xl border border-[#140f10]/10 bg-white p-6 shadow-[0_12px_32px_-20px_rgba(20,15,16,0.12)]">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs text-[#786d70]">Per-visit technical record</p>
              <h3 className="mt-0.5 text-lg font-medium text-[#140f10]">Colour formulas &amp; safety alerts</h3>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-md bg-[#6b1f2e]/8 px-2.5 py-1 text-xs font-medium text-[#6b1f2e]">
              <Lock className="size-3.5" strokeWidth={1.5} />
              Encrypted at rest
            </span>
          </div>

          <div className="mt-4 rounded-lg border border-[#6b1f2e]/15 bg-[#6b1f2e]/[0.04] px-3.5 py-2.5 text-sm text-[#140f10]">
            <span className="font-medium text-[#6b1f2e]">Automatic allergy alerts:</span> Entering an allergy automatically flags future appointments while keeping the medical note encrypted in PostgreSQL.
          </div>

          <div className="mt-5 overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[#140f10]/10 text-xs text-[#786d70]">
                  <th className="py-2 pr-3 font-normal">Visit</th>
                  <th className="py-2 pr-3 font-normal">Formula</th>
                  <th className="py-2 pr-3 font-normal">Ratio</th>
                  <th className="py-2 text-right font-normal">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#140f10]/6 tabular-nums">
                {formulaRows.map((f) => (
                  <tr key={f.visit}>
                    <td className="py-3 pr-3 font-mono text-xs text-[#786d70] whitespace-nowrap">{f.visit}</td>
                    <td className="py-3 pr-3">
                      <span className="font-medium text-[#140f10]">{f.mix}</span>
                      <span className="ml-2 text-xs text-[#786d70]">{f.dev}</span>
                    </td>
                    <td className="py-3 pr-3 font-mono text-xs text-[#52494b] whitespace-nowrap">{f.ratio}</td>
                    <td className="py-3 text-right font-mono text-xs text-[#140f10] whitespace-nowrap">{f.min}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <p className="mt-5 border-t border-[#140f10]/8 pt-3.5 text-xs text-[#786d70]">
          Audit logs track every update without ever exposing encrypted allergy, sensitivity or note text.
        </p>
      </div>

      {/* Right: Private one-time client details link */}
      <div className="flex flex-col justify-between rounded-2xl border border-[#140f10]/10 bg-[#fcfaf9] p-6">
        <div className="grid gap-4">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-xs font-medium text-[#140f10]">
              <Link2 className="size-3.5 text-[#6b1f2e]" strokeWidth={1.5} />
              Private details link
            </span>
            <span className="font-mono text-xs text-[#786d70]">Single use · 30d</span>
          </div>

          <div className="rounded-lg border border-[#140f10]/8 bg-white px-3 py-2 font-mono text-xs text-[#52494b] truncate">
            your-salon/details/[private-token]
          </div>

          <p className="text-sm leading-relaxed text-[#52494b]">
            Send the link by WhatsApp, SMS or email. Clients choose directly from your salon&apos;s dropdowns on their own phone - no desk typing or CSV mismatches.
          </p>

          <dl className="divide-y divide-[#140f10]/6 rounded-xl border border-[#140f10]/8 bg-white px-4 text-xs">
            {formFields.map((field) => (
              <div key={field.label} className="flex items-center justify-between gap-3 py-2.5">
                <dt className="font-medium text-[#140f10]">{field.label}</dt>
                <dd className="text-[#786d70]">{field.type}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="mt-5 flex items-start gap-2.5 border-t border-[#140f10]/8 pt-3.5 text-xs text-[#52494b]">
          <span className="mt-0.5 grid size-4 shrink-0 place-items-center rounded bg-[#6b1f2e] text-[#fbf6f5]">
            <Check className="size-3" strokeWidth={2} />
          </span>
          <span>Submit stays locked until the client ticks explicit data-storage consent.</span>
        </div>
      </div>
    </div>
  );
}

/** Chapter 03 visual: 80mm thermal receipt + retail/pro stock & floor controls. */
export function FrontDeskPreview() {
  const floorRows = [
    { label: "Retail shelves", meta: "Low-stock alerts when products hit reorder level", value: "Auto alert", alert: true },
    { label: "Back-bar professional stock", meta: "Tracked separately from retail inventory", value: "Per product", alert: false },
    { label: "Stylist commission & tips", meta: "Calculated per service and retail sale", value: "Exportable", alert: false },
    { label: "Shared front-desk device", meta: "Fast staff switching on reception tablets", value: "PIN unlock", alert: false },
  ];

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      {/* Left: Tactile 80mm receipt */}
      <div className="rounded-2xl border border-[#140f10]/10 bg-white p-6 shadow-[0_12px_32px_-20px_rgba(20,15,16,0.12)]">
        <div className="flex items-center justify-between border-b border-dashed border-[#140f10]/15 pb-3">
          <div>
            <p className="text-sm font-medium text-[#140f10]">Salon receipt</p>
            <p className="font-mono text-xs text-[#786d70] tabular-nums">Invoice · 80mm / 58mm / A4</p>
          </div>
          <Receipt className="size-4 text-[#786d70]" strokeWidth={1.5} />
        </div>

        <ul className="divide-y divide-[#140f10]/6 py-2 text-sm tabular-nums">
          <li className="flex items-baseline justify-between gap-3 py-2.5">
            <div>
              <p className="text-[#140f10]">Balayage &amp; Tone</p>
              <p className="text-xs text-[#786d70]">Appointment service</p>
            </div>
            <span className="font-mono text-[#140f10]">$185.00</span>
          </li>
          <li className="flex items-baseline justify-between gap-3 py-2.5">
            <div>
              <p className="text-[#140f10]">Bond Repair Treatment · 100ml</p>
              <p className="text-xs text-[#786d70]">Retail product × 1</p>
            </div>
            <span className="font-mono text-[#140f10]">$32.00</span>
          </li>
        </ul>

        <div className="border-t border-dashed border-[#140f10]/15 pt-3 text-sm tabular-nums">
          <div className="flex justify-between text-xs text-[#52494b]">
            <span>Card payment</span>
            <span className="font-mono">$150.00</span>
          </div>
          <div className="mt-1 flex justify-between text-xs text-[#52494b]">
            <span>Cash payment</span>
            <span className="font-mono">$67.00</span>
          </div>
          <div className="mt-2.5 flex justify-between border-t border-[#140f10]/8 pt-2.5 font-medium text-[#140f10]">
            <span>Total paid</span>
            <span className="font-mono">$217.00</span>
          </div>
        </div>
        <p className="mt-3 text-xs text-[#786d70]">Split payments, refunds and end-of-day cash drawer reconciliation built in.</p>
      </div>

      {/* Right: Stock, commission & shared desk ledger */}
      <div className="flex flex-col justify-between rounded-2xl border border-[#140f10]/10 bg-white p-6">
        <div>
          <p className="text-xs text-[#786d70]">Floor operations</p>
          <h3 className="mt-1 text-lg font-medium text-[#140f10]">Stock, commissions and shared desks</h3>
          <p className="mt-1.5 text-sm leading-relaxed text-[#52494b]">
            Separate retail shelves from back-bar colour stock, track stylist commissions and tips per sale, and let staff switch at a shared reception tablet with a PIN.
          </p>

          <ul className="mt-5 divide-y divide-[#140f10]/8 border-t border-[#140f10]/8">
            {floorRows.map((row) => (
              <li key={row.label} className="flex items-center justify-between gap-4 py-3.5 text-sm">
                <div className="min-w-0">
                  <p className="truncate font-medium text-[#140f10]">{row.label}</p>
                  <p className="text-xs text-[#786d70]">{row.meta}</p>
                </div>
                <span
                  className={`shrink-0 font-mono text-xs tabular-nums ${
                    row.alert
                      ? "rounded bg-[#6b1f2e]/10 px-2 py-0.5 font-medium text-[#6b1f2e]"
                      : "text-[#140f10]"
                  }`}
                >
                  {row.value}
                </span>
              </li>
            ))}
          </ul>
        </div>

        <p className="mt-4 text-xs text-[#786d70]">
          Role-based permissions for owners, managers, receptionists and stylists.
        </p>
      </div>
    </div>
  );
}
