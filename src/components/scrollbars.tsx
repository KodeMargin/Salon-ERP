"use client";

import { useEffect } from "react";

/** Marks whatever is scrolling with data-scrolling for a moment; globals.css only paints scrollbars there. */
export function Scrollbars() {
  useEffect(() => {
    const timers = new WeakMap<Element, number>();
    const onScroll = (e: Event) => {
      const el = e.target instanceof Element ? e.target : document.documentElement;
      el.setAttribute("data-scrolling", "");
      clearTimeout(timers.get(el));
      timers.set(el, window.setTimeout(() => el.removeAttribute("data-scrolling"), 800));
    };
    // Scroll events don't bubble; capture sees every scroller on the page.
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => document.removeEventListener("scroll", onScroll, { capture: true });
  }, []);
  return null;
}
