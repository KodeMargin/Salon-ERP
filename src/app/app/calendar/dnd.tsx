"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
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
 * 1.11 touch: a finger scrolls as usual; press and hold a card (400 ms) to pick it up, then drag.
 */
export function CalendarDnd({ top, ppm, snap, canCreate, children }: { top: number; ppm: number; snap: number; canCreate: boolean; children: ReactNode }) {
  const router = useRouter();
  const drag = useRef<Drag | null>(null);
  const swallowClick = useRef(false);
  const hold = useRef<{ timer: number; x: number; y: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [message, setMessage] = useState<string | null>(null);

  // Once a card is picked up by touch, the finger moves it instead of scrolling (needs a non-passive listener).
  useEffect(() => {
    const el = box.current!;
    const stop = (e: TouchEvent) => { if (drag.current) e.preventDefault(); };
    el.addEventListener("touchmove", stop, { passive: false });
    return () => el.removeEventListener("touchmove", stop);
  }, []);
  const cancelHold = () => { if (hold.current) clearTimeout(hold.current.timer); hold.current = null; };

  const reset = (d: Drag) => { d.card.style.transform = ""; d.card.style.height = `${d.height}px`; d.card.style.zIndex = ""; };

  return (
    <div
      ref={box}
      className="[-webkit-touch-callout:none]"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        const el = e.target as HTMLElement;
        const card = el.closest<HTMLElement>("[data-booking]");
        const col = el.closest<HTMLElement>("[data-col]");
        if (!col || card?.dataset.editable === undefined) return;
        const { pointerId, clientX: x0, clientY: y0 } = e;
        const pick = () => {
          drag.current = { card, col, target: col, mode: el.closest("[data-resize]") ? "resize" : "move", x0, y0,
                           height: card.offsetHeight, steps: 0, moved: false };
          card.setPointerCapture(pointerId);
        };
        if (e.pointerType !== "touch") return pick();
        cancelHold();
        hold.current = { x: x0, y: y0, timer: window.setTimeout(() => {
          hold.current = null;
          pick();
          card.style.zIndex = "20";
          navigator.vibrate?.(10);
        }, 400) };
      }}
      onPointerMove={(e) => {
        if (hold.current && Math.hypot(e.clientX - hold.current.x, e.clientY - hold.current.y) > 8) cancelHold(); // a scroll, not a hold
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
        cancelHold();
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
      onPointerCancel={() => { cancelHold(); if (drag.current) reset(drag.current); drag.current = null; }}
      onContextMenu={(e) => { if (drag.current || hold.current) e.preventDefault(); }} // the long press isn't a right-click
      onClickCapture={(e) => {
        if (!swallowClick.current) return;
        swallowClick.current = false;
        e.preventDefault();
        e.stopPropagation();
      }}
      // A click (or a tap: never a scroll) on an empty spot books it.
      onClick={(e) => {
        const el = e.target as HTMLElement;
        const col = el.closest<HTMLElement>("[data-col]");
        if (!col || !canCreate || el.closest("[data-booking],[data-block]")) return;
        const min = top + Math.floor((e.clientY - col.getBoundingClientRect().top) / ppm / snap) * snap;
        router.push(`/app/bookings/new?date=${col.dataset.date}&time=${hhmm(min)}${col.dataset.staff ? `&staff=${col.dataset.staff}` : ""}`);
      }}
    >
      {message && <p role="alert" className="mb-2 rounded-lg bg-destructive/10 p-2 text-sm text-destructive">{message}</p>}
      {children}
    </div>
  );
}
