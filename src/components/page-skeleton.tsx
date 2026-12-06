import { Panel } from "@/components/page-header";

/**
 * What a page shows while it streams in: the shape of a page panel in grey. Every signed-in page has a loading.tsx
 * that re-exports this, so a sidebar click paints at once instead of waiting for the session and the database
 * (instant navigation; src/app/loading.test.mjs keeps every page covered).
 */
export function PageSkeleton() {
  return (
    <Panel className="grid gap-4" aria-busy="true" aria-label="Loading">
      <div className="h-9 w-56 animate-pulse rounded-lg bg-muted" />
      <div className="h-4 w-80 max-w-full animate-pulse rounded bg-muted" />
      <div className="h-40 animate-pulse rounded-xl bg-muted" />
      <div className="h-24 animate-pulse rounded-xl bg-muted" />
    </Panel>
  );
}

/**
 * The whole console in grey (sidebar, header, page) for the first load, while the session is read. Same layout as
 * AppShell, so the real shell replaces it without a jump. It's static (no cookies on the server), so a tiny inline script
 * applies the theme and sidebar cookies, the ones AppShell reads, before the first paint: no light flash in dark mode.
 */
export function ShellSkeleton() {
  return (
    <div className="group/shell console flex min-h-dvh w-full bg-background" aria-busy="true" aria-label="Loading">
      <aside className="sticky top-3 my-3 ml-3 hidden h-[calc(100dvh-1.5rem)] shrink-0 self-start flex-col rounded-2xl bg-sidebar shadow-panel w-64 gap-2 px-3 group-data-collapsed/shell:w-16 md:flex">
        <div className="flex h-20 items-center gap-3 px-2 group-data-collapsed/shell:justify-center group-data-collapsed/shell:px-0">
          <div className="size-10 shrink-0 animate-pulse rounded-lg bg-sidebar-accent" />
          <div className="h-4 w-28 animate-pulse rounded bg-sidebar-accent group-data-collapsed/shell:hidden" />
        </div>
        {Array.from({ length: 10 }, (_, i) => (
          <div key={i} className="mx-2 h-5 w-32 animate-pulse rounded bg-sidebar-accent group-data-collapsed/shell:mx-auto group-data-collapsed/shell:w-5" />
        ))}
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 items-center px-4 md:px-6">
          <div className="h-4 w-28 animate-pulse rounded bg-muted" />
          <div className="ml-auto h-9 w-36 animate-pulse rounded-lg bg-muted" />
        </header>
        <main className="flex-1 px-4 pt-2 pb-6 md:px-6">
          <div className="w-full max-w-[1600px]"><PageSkeleton /></div>
        </main>
      </div>
      <script dangerouslySetInnerHTML={{ __html: SHELL_COOKIES }} />
    </div>
  );
}

// Runs while the HTML streams in, before the skeleton is painted. Fixed text, no user input.
const SHELL_COOKIES = `(function(e){var c=document.cookie;if(/(^|; )theme=dark(;|$)/.test(c))e.classList.add("dark");if(/(^|; )sidebar=collapsed(;|$)/.test(c))e.setAttribute("data-collapsed","")})(document.currentScript.parentElement)`;
