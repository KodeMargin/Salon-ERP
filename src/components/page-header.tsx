import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "cn";

/**
 * A white rounded panel on the console's grey canvas. Pages are one or more of these.
 * *:min-w-0: grid children may shrink below their content (tab bars, tables), so they scroll instead of widening the page.
 */
export function Panel({ fill, className, children, ...props }: React.ComponentProps<"section"> & {
  /** lg+: exactly the screen's height under the header (less --fill-above, set by a layout with a bar above its pages), so the window doesn't scroll; pair with SPLIT. */
  fill?: boolean;
}) {
  return <section className={cn("min-w-0 rounded-2xl bg-card p-5 shadow-panel *:min-w-0 md:p-7", fill && "lg:flex lg:h-[calc(100dvh-6rem-var(--fill-above,0px))] lg:flex-col", className)} {...props}>{children}</section>;
}

/**
 * For the side-by-side grid in a `fill` Panel (list beside a form, catalogue beside the bill): on lg+ each column grows
 * to its content and then scrolls on its own, so the page header and the other column stay where they are. 6rem in
 * Panel is the header (4rem) plus main's padding; the calendar page does the same at xl. Below lg the page scrolls.
 * *:relative: absolutely positioned bits in a column (sr-only text, hidden native inputs) are clipped by its scroll
 * instead of stretching the window.
 */
export const SPLIT = "lg:min-h-0 lg:flex-1 lg:grid-rows-[minmax(0,1fr)] lg:*:relative lg:*:max-h-full lg:*:overflow-y-auto";

/** For a Tabs inside a `fill` Panel: takes the rest of the height; a tab without SPLIT then scrolls as one. */
export const FILL_TABS = "lg:min-h-0 lg:flex-1";
export const FILL_TAB = "lg:min-h-0 lg:overflow-y-auto";

/**
 * A page's title and controls (tabs, filters) as their own panel, above the panel(s) with the content: on lg+ it stays
 * under the app header (4rem) while the rest scrolls beneath it, a whole floating card at all times. Put it and the
 * content in one `grid gap-3` wrapper (the sticky range). Below lg the controls wrap tall, so they scroll away.
 */
export function StickyHead({ className, children }: { className?: string; children: ReactNode }) {
  return <Panel className={cn("grid gap-4 p-4 md:p-5 lg:sticky lg:top-16 lg:z-20", className)}>{children}</Panel>;
}

/** Title row of a panel: optional back link, the page title, description, actions on the right. */
export function PageHeader({ title, description, back, children }: {
  title: ReactNode;
  description?: ReactNode;
  back?: { href: string; label: string };
  children?: ReactNode;
}) {
  return (
    <div className="grid gap-1">
      {back && <Link href={back.href} className="w-fit text-sm text-muted-foreground hover:text-foreground">← {back.label}</Link>}
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto font-heading text-3xl leading-tight font-medium tracking-tight text-foreground">{title}</h1>
        {children}
      </div>
      {description && <div className="text-sm text-muted-foreground">{description}</div>}
    </div>
  );
}

/** Segmented control: one option per segment, the current one raised. */
export function Segmented({ options, label }: { options: { href: string; label: string; active: boolean }[]; label: string }) {
  return (
    <nav aria-label={label} className="flex max-w-full overflow-x-auto rounded-lg bg-muted p-0.5 text-sm [scrollbar-width:none]">
      {options.map((o) => (
        <Link key={o.label} href={o.href} aria-current={o.active ? "page" : undefined}
          className={cn("shrink-0 rounded-md px-3 py-1 whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground", o.active && "bg-card font-medium text-foreground shadow-[0_1px_2px_rgb(60_20_30/0.08),0_2px_6px_-2px_rgb(60_20_30/0.08)]")}>
          {o.label}
        </Link>
      ))}
    </nav>
  );
}

/** The status mark used across the console: a small tone dot (tone-* in globals.css) and a quiet label. */
export function Tag({ tone, className, children }: { tone: string; className?: string; children: ReactNode }) {
  return (
    <span className={cn("inline-flex w-fit items-center gap-1.5 text-xs whitespace-nowrap text-muted-foreground", className)}>
      <span aria-hidden className={cn("size-2 shrink-0 rounded-full tone-dot", tone)} />
      {children}
    </span>
  );
}
