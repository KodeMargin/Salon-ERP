import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "cn";

/**
 * A white rounded panel on the console's grey canvas. Pages are one or more of these.
 * *:min-w-0: grid children may shrink below their content (tab bars, tables), so they scroll instead of widening the page.
 */
export function Panel({ className, children, ...props }: React.ComponentProps<"section">) {
  return <section className={cn("min-w-0 rounded-2xl bg-card p-5 shadow-[0_1px_2px_rgba(28,25,23,0.04)] ring-1 ring-foreground/[0.05] *:min-w-0 md:p-6", className)} {...props}>{children}</section>;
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
        <h1 className="mr-auto text-3xl leading-tight font-medium text-foreground">{title}</h1>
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
          className={cn("shrink-0 rounded-md px-3 py-1 whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground", o.active && "bg-card font-medium text-foreground shadow-[0_1px_2px_rgba(28,25,23,0.06)]")}>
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
