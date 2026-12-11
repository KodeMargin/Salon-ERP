"use client";

import { useState } from "react";
import { Lock, Scissors } from "lucide-react";

type Slot = {
  id: string;
  time: string;
  duration: string;
  chair: string;
  service: string;
  role: string;
  status: "In chair" | "Confirmed" | "Booked";
  hasAllergyFlag: boolean;
  allergySummary?: string;
  formula?: {
    visit: string;
    product: string;
    ratio: string;
    developer: string;
    time: string;
    note: string;
  };
  workflowNote: string;
  channel: string;
};

const SLOTS: Slot[] = [
  {
    id: "s1",
    time: "09:30",
    duration: "2h 15m",
    chair: "Chair 01",
    service: "Balayage & Tone",
    role: "Senior colourist",
    status: "In chair",
    hasAllergyFlag: true,
    allergySummary: "Allergy alert surfaces automatically on every booking. Details stay encrypted at rest.",
    formula: {
      visit: "Previous visit",
      product: "Permanent colour + gloss toner",
      ratio: "1 : 1.5",
      developer: "20 vol",
      time: "35 min",
      note: "Exact colour mix, developer volume and basin timing saved directly to the appointment.",
    },
    workflowNote: "Profile preferences and consent submitted via private client link.",
    channel: "Booked online",
  },
  {
    id: "s2",
    time: "11:15",
    duration: "1h 00m",
    chair: "Chair 02",
    service: "Cut & Blowout",
    role: "Lead stylist",
    status: "Confirmed",
    hasAllergyFlag: false,
    workflowNote: "Confirmation email, .ics calendar file and automated reminder sent with a self-service reschedule link.",
    channel: "Booked online",
  },
  {
    id: "s3",
    time: "13:30",
    duration: "1h 30m",
    chair: "Chair 01",
    service: "Root Retouch & Gloss",
    role: "Senior colourist",
    status: "Confirmed",
    hasAllergyFlag: false,
    formula: {
      visit: "Previous visit",
      product: "Base shade + cool neutraliser",
      ratio: "1 : 1",
      developer: "10 vol",
      time: "30 min",
      note: "Formula history stays attached to the client record so any stylist can pick up seamlessly.",
    },
    workflowNote: "Ready for one-tap checkout into POS with retail add-ons.",
    channel: "Booked at desk",
  },
  {
    id: "s4",
    time: "15:15",
    duration: "45m",
    chair: "Chair 03",
    service: "Keratin Express",
    role: "Treatment specialist",
    status: "Booked",
    hasAllergyFlag: true,
    allergySummary: "Sensitivities and allergy flags appear before the service begins - never stored in plain text.",
    workflowNote: "Service duration and staff availability verified automatically to prevent double-booking.",
    channel: "Booked online",
  },
];

/**
 * Interactive salon day-sheet rising from the bottom of the hero.
 * Demonstrates real Aura Salon workflows (ledger times, chair status, encrypted allergy flag, colour formula)
 * without displaying any dummy personal data.
 */
export function DaySheet() {
  const [selectedId, setSelectedId] = useState<string>(SLOTS[0].id);
  const active = SLOTS.find((s) => s.id === selectedId) ?? SLOTS[0];

  return (
    <div className="overflow-hidden rounded-2xl border border-[#140f10]/10 bg-white shadow-[0_24px_60px_-24px_rgba(20,15,16,0.18),0_2px_6px_rgba(20,15,16,0.04)]">
      {/* Quiet desk bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#140f10]/8 px-5 py-3.5 sm:px-6">
        <div className="flex items-center gap-3">
          <span className="flex items-center gap-2 text-sm font-medium text-[#140f10]">
            <span className="size-2 rounded-full bg-[#6b1f2e]" aria-hidden="true" />
            Today&apos;s appointment ledger
          </span>
          <span className="text-sm text-[#786d70]">Front desk view</span>
        </div>
        <div className="flex items-center gap-4 text-xs text-[#52494b] tabular-nums">
          <span>4 scheduled slots</span>
          <span className="hidden sm:inline text-[#140f10]/20" aria-hidden="true">·</span>
          <span className="hidden sm:inline">3 chairs active</span>
        </div>
      </div>

      {/* Ledger + live appointment detail */}
      <div className="grid lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        {/* Left: appointment ledger */}
        <div className="divide-y divide-[#140f10]/8 border-b border-[#140f10]/8 lg:border-r lg:border-b-0">
          <div className="grid grid-cols-[64px_minmax(0,1fr)_auto] items-center gap-4 px-5 py-2.5 text-xs text-[#786d70] sm:px-6">
            <span>Time</span>
            <span>Service &amp; chair</span>
            <span className="text-right">Status</span>
          </div>
          {SLOTS.map((slot) => {
            const isSelected = slot.id === active.id;
            return (
              <button
                key={slot.id}
                type="button"
                onClick={() => setSelectedId(slot.id)}
                aria-pressed={isSelected}
                className={`group grid w-full grid-cols-[64px_minmax(0,1fr)_auto] items-center gap-4 px-5 py-4 text-left transition-colors duration-150 sm:px-6 ${
                  isSelected
                    ? "bg-[#f5f1ef] shadow-[inset_2px_0_0_#6b1f2e]"
                    : "bg-white hover:bg-[#faf7f6]"
                }`}
              >
                <div className="grid gap-0.5 tabular-nums">
                  <span className="font-mono text-sm font-medium text-[#140f10]">{slot.time}</span>
                  <span className="text-xs text-[#786d70]">{slot.duration}</span>
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-sm font-medium text-[#140f10]">{slot.service}</span>
                    {slot.hasAllergyFlag && (
                      <span className="rounded bg-[#6b1f2e]/10 px-1.5 py-0.5 text-xs font-medium text-[#6b1f2e]">
                        Allergy flag
                      </span>
                    )}
                  </div>
                  <p className="truncate text-sm text-[#52494b]">
                    {slot.chair} <span className="text-[#786d70]">· {slot.role}</span>
                  </p>
                </div>
                <div className="flex items-center justify-end gap-1.5 text-xs text-[#52494b]">
                  {slot.status === "In chair" && (
                    <span className="size-1.5 rounded-full bg-[#6b1f2e]" aria-hidden="true" />
                  )}
                  <span className={slot.status === "In chair" ? "font-medium text-[#6b1f2e]" : "text-[#52494b]"}>
                    {slot.status}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Right: selected slot workflow details */}
        <div className="flex flex-col justify-between gap-5 bg-[#fcfaf9] p-5 sm:p-6">
          <div className="grid gap-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs text-[#786d70]">{active.chair} · {active.channel}</p>
                <h3 className="mt-0.5 text-xl font-medium tracking-[-0.01em] text-[#140f10]">{active.service}</h3>
                <p className="text-sm text-[#52494b]">
                  {active.role} · <span className="font-mono tabular-nums">{active.time}</span> ({active.duration})
                </p>
              </div>
              <span className="rounded-md border border-[#140f10]/10 bg-white px-2.5 py-1 text-xs font-medium text-[#140f10]">
                {active.status}
              </span>
            </div>

            {active.allergySummary && (
              <div className="flex items-start justify-between gap-3 rounded-lg border border-[#6b1f2e]/20 bg-[#6b1f2e]/[0.05] px-3.5 py-2.5 text-sm">
                <div className="min-w-0">
                  <p className="font-medium text-[#6b1f2e]">Safety alert active</p>
                  <p className="text-[#140f10]">{active.allergySummary}</p>
                </div>
                <span className="mt-0.5 flex shrink-0 items-center gap-1 text-xs text-[#786d70]">
                  <Lock className="size-3.5" strokeWidth={1.5} />
                  Encrypted
                </span>
              </div>
            )}

            {active.formula ? (
              <div className="rounded-xl border border-[#140f10]/8 bg-white p-4">
                <div className="flex items-center justify-between gap-2 border-b border-[#140f10]/8 pb-2.5">
                  <span className="flex items-center gap-2 text-xs font-medium text-[#140f10]">
                    <Scissors className="size-3.5 text-[#786d70]" strokeWidth={1.5} />
                    Saved colour formula
                  </span>
                  <span className="text-xs text-[#786d70]">{active.formula.visit}</span>
                </div>
                <p className="mt-3 text-sm font-medium text-[#140f10]">{active.formula.product}</p>
                <dl className="mt-2.5 grid grid-cols-3 gap-2 border-t border-[#140f10]/6 pt-2.5 text-xs tabular-nums">
                  <div>
                    <dt className="text-[#786d70]">Ratio</dt>
                    <dd className="mt-0.5 font-mono text-[#140f10]">{active.formula.ratio}</dd>
                  </div>
                  <div>
                    <dt className="text-[#786d70]">Developer</dt>
                    <dd className="mt-0.5 font-mono text-[#140f10]">{active.formula.developer}</dd>
                  </div>
                  <div>
                    <dt className="text-[#786d70]">Processing</dt>
                    <dd className="mt-0.5 font-mono text-[#140f10]">{active.formula.time}</dd>
                  </div>
                </dl>
                <p className="mt-2.5 text-xs leading-relaxed text-[#52494b]">{active.formula.note}</p>
              </div>
            ) : (
              <div className="rounded-xl border border-[#140f10]/8 bg-white p-4">
                <p className="text-xs font-medium text-[#140f10]">Desk workflow</p>
                <p className="mt-1.5 text-sm leading-relaxed text-[#52494b]">{active.workflowNote}</p>
              </div>
            )}
          </div>

          <div className="border-t border-[#140f10]/8 pt-3 text-xs text-[#52494b]">
            {active.formula ? active.workflowNote : "Client history, visit count and preferences stay one click away."}
          </div>
        </div>
      </div>
    </div>
  );
}
