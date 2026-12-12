"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";

const WARN_MS = 60_000;

/**
 * 1.79: signs out after `minutes` with no activity in any tab of the app (they share the last-active time
 * through localStorage). Shows a 60-second countdown banner before signing out, and throttles localStorage writes.
 */
export function IdleLogout({ minutes, signOut }: { minutes: number; signOut: () => Promise<void> }) {
  const [secsLeft, setSecsLeft] = useState<number | null>(null);
  const lastWrite = useRef(0);
  const signingOut = useRef(false);

  const safeSet = (val: string) => {
    try { localStorage.setItem("aura:last-active", val); } catch { /* ignore private mode/quota errors */ }
  };
  const safeGet = () => {
    try { return Number(localStorage.getItem("aura:last-active") ?? Date.now()); } catch { return Date.now(); }
  };

  useEffect(() => {
    const touch = () => {
      const now = Date.now();
      if (now - lastWrite.current < 2000) return;
      lastWrite.current = now;
      safeSet(String(now));
      setSecsLeft(null);
    };
    safeSet(String(Date.now()));
    const events = ["pointerdown", "keydown", "scroll", "touchstart"] as const;
    events.forEach((e) => window.addEventListener(e, touch, { passive: true }));
    const timer = setInterval(() => {
      const remaining = minutes * 60_000 - (Date.now() - safeGet());
      if (remaining <= 0) {
        if (signingOut.current) return;
        signingOut.current = true;
        clearInterval(timer);
        void signOut();
      } else if (remaining <= WARN_MS) {
        setSecsLeft(Math.ceil(remaining / 1000));
      } else {
        setSecsLeft(null);
      }
    }, 5_000);
    return () => {
      clearInterval(timer);
      events.forEach((e) => window.removeEventListener(e, touch));
    };
  }, [minutes, signOut]);

  if (secsLeft === null) return null;
  return (
    <div role="alert" className="fixed right-4 bottom-4 z-50 flex items-center gap-3 rounded-xl border bg-card px-4 py-3 text-sm shadow-raised">
      <span>Signing out in <strong className="tabular-nums">{secsLeft}s</strong> due to inactivity.</span>
      <Button type="button" size="xs" onClick={() => { lastWrite.current = Date.now(); safeSet(String(Date.now())); setSecsLeft(null); }}>
        Stay signed in
      </Button>
    </div>
  );
}
