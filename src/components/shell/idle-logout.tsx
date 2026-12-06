"use client";

import { useEffect } from "react";

/**
 * 1.79: signs out after `minutes` with no activity in any tab of the app (they share the last-active time
 * through localStorage). The server session ends too, so the device needs the password again.
 */
export function IdleLogout({ minutes, signOut }: { minutes: number; signOut: () => Promise<void> }) {
  useEffect(() => {
    const key = "aura:last-active";
    const touch = () => localStorage.setItem(key, String(Date.now()));
    touch();
    const events = ["pointerdown", "keydown", "scroll", "touchstart"] as const;
    events.forEach((e) => window.addEventListener(e, touch, { passive: true }));
    const timer = setInterval(() => {
      if (Date.now() - Number(localStorage.getItem(key) ?? Date.now()) > minutes * 60_000) {
        clearInterval(timer);
        void signOut();
      }
    }, 30_000);
    return () => {
      clearInterval(timer);
      events.forEach((e) => window.removeEventListener(e, touch));
    };
  }, [minutes, signOut]);
  return null;
}
