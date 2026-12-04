"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type ReactNode } from "react";
import { dragBooking } from "../bookings/actions";

const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

type Drag = {
  card: HTMLElement; col: HTMLElement; target: HTMLElement; mode: "move" | "resize";
  x0: number; y0: number; height: number; steps: number; moved: boolean;
};

/**
 * 1.20 on the server-rendered calendar grid. Columns carry data-col (data-date, data-staff); booking cards carry data-booking
 * (data-start: minutes after midnight, data-len) and data-editable; a card's [data-resize] edge resizes it.
 * Click an empty spot: a new booking there. Drag a card: move it (any column); drag its bottom edge: resize. Both snap to `snap`
 * minutes; the server has the last word, and a clash puts the card back.
 * ponytail: mouse and pen only; touch keeps scrolling the calendar (tablet drag comes with the 1.11 front-desk layout).
 */
export function CalendarDnd({ top, ppm, snap, canCreate, children }: { top: number; ppm: number; snap: number; canCreate: boolean; children: ReactNode }) {
  const router = useRouter();
  const drag = useRef<Drag | null>(null);
  const swallowClick = useRef(false);
  const [message, setMessage] = useState<string | null>(null);

  const reset = (d: Drag) => { d.card.style.transform = ""; d.card.style.height = `${d.height}px`; d.card.style.zIndex = ""; };

  return (
    <div
      onPointerDown={(e) => {
        if (e.button !== 0 || e.pointerType === "touch") return;
        const el = e.target as HTMLElement;
        const card = el.closest<HTMLElement>("[data-booking]");
        const col = el.closest<HTMLElement>("[data-col]");
        if (!col) return;
        if (card) {
          if (!card.dataset.editable) return;
          drag.current = { card, col, target: col, mode: el.closest("[data-resize]") ? "resize" : "move", x0: e.clientX, y0: e.clientY,
                           height: card.offsetHeight, steps: 0, moved: false };
          card.setPointerCapture(e.pointerId);
          return;
        }
        if (!canCreate || el.closest("[data-block]")) return;
        const min = top + Math.floor((e.clientY - col.getBoundingClientRect().top) / ppm / snap) * snap;
        router.push(`/app/bookings/new?date=${col.dataset.date}&time=${hhmm(min)}${col.dataset.staff ? `&staff=${col.dataset.staff}` : ""}`);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const dy = e.clientY - d.y0, dx = e.clientX - d.x0;
        if (!d.moved && Math.abs(dy) < 4 && Math.abs(dx) < 4) return;
        d.moved = true;
        d.steps = Math.round(dy / (snap * ppm));
        d.card.style.zIndex = "20";
        if (d.mode === "resize") {
          d.steps = Math.max(d.steps, Math.ceil((5 - Number(d.card.dataset.len)) / snap)); // at least 5 minutes long
          d.card.style.height = `${d.height + d.steps * snap * ppm}px`;
          return;
        }
        const over = document.elementsFromPoint(e.clientX, e.clientY).find((x) => x instanceof HTMLElement && x.dataset.col !== undefined) as HTMLElement | undefined;
        if (over) d.target = over;
        d.card.style.transform = `translate(${d.target.getBoundingClientRect().left - d.col.getBoundingClientRect().left}px, ${d.steps * snap * ppm}px)`;
      }}
      onPointerUp={async () => {
        const d = drag.current;
        drag.current = null;
        if (!d?.moved) return;
        swallowClick.current = true; // the click that follows the drag must not open the booking
        const start = Number(d.card.dataset.start), len = Number(d.card.dataset.len);
        const move = d.mode === "move";
        const newStart = move ? start + d.steps * snap : start;
        const newLen = move ? len : len + d.steps * snap;
        if ((move && d.steps === 0 && d.target === d.col) || (!move && d.steps === 0)) return reset(d);
        if (newStart < 0 || newStart + newLen > 24 * 60) { setMessage("A booking has to stay within the day."); return reset(d); }
        const r = await dragBooking(d.card.dataset.booking!, d.target.dataset.date!, hhmm(newStart), newLen, d.target.dataset.staff ?? null);
        reset(d);
        setMessage(r?.error ?? null);
      }}
      onPointerCancel={() => { if (drag.current) reset(drag.current); drag.current = null; }}
      onClickCapture={(e) => {
        if (!swallowClick.current) return;
        swallowClick.current = false;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      {message && <p role="alert" className="mb-2 rounded-lg bg-destructive/10 p-2 text-sm text-destructive">{message}</p>}
      {children}
    </div>
  );
}
