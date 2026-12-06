"use client";

import { useEffect, useState } from "react";
import { readSite, type Site } from "@/lib/site";
import { SalonPage, SiteFrame, type PageData, type PageTenant } from "../view";

/** Messages between the editor (parent window) and this preview. Same origin only. */
export const PREVIEW_READY = "aura:preview-ready";
export const PREVIEW_UPDATE = "aura:preview-update";

/** The page as the owner edits it: the editor posts { site, brandColor } on every change and it re-renders. */
export function LivePreview({ t, site: saved, brandColor: savedColor, data }: {
  t: PageTenant; site: Site; brandColor: string | null; data: PageData;
}) {
  const [{ site, brandColor }, setPage] = useState({ site: saved, brandColor: savedColor });
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== location.origin || e.source !== window.parent || e.data?.type !== PREVIEW_UPDATE) return;
      setPage({ site: readSite(e.data.site), brandColor: typeof e.data.brandColor === "string" ? e.data.brandColor : savedColor });
    };
    addEventListener("message", onMessage);
    window.parent.postMessage({ type: PREVIEW_READY }, location.origin); // the editor answers with its current form
    return () => removeEventListener("message", onMessage);
  }, [savedColor]);

  return (
    // A preview: links to other pages do nothing; links to a section (#id, or /slug#id from the header) scroll to it.
    <div className="contents" onClickCapture={(e) => {
      const href = (e.target as Element).closest("a")?.getAttribute("href");
      if (!href) return;
      e.preventDefault();
      const hash = href.split("#")[1];
      if (hash && (href.startsWith("#") || href.startsWith(`/${t.slug}#`))) document.getElementById(hash)?.scrollIntoView();
    }}>
      <SiteFrame t={t} site={site} brandColor={brandColor}>
        <SalonPage t={t} site={site} data={data} base={`/${t.slug}`} />
      </SiteFrame>
    </div>
  );
}
