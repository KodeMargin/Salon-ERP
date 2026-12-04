import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "cn";

/**
 * A white rounded panel on the console's grey canvas. Pages are one or more of these.
 * *:min-w-0: grid children may shrink below their content (tab bars, tables), so they scroll instead of widening the page.
 */
export function Panel({ className, children, ...props }: React.ComponentProps<"section">) {
  return <section className={cn("min-w-0 rounded-3xl bg-card p-5 shadow-[0_1px_3px_rgba(16,24,40,0.05)] *:min-w-0 md:p-6", className)} {...props}>{children}</section>;
}

/** Title row of a panel: optional back link, blue title, description, actions on the right. */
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
        <h1 className="mr-auto text-xl font-semibold text-primary">{title}</h1>
        {children}
      </div>
      {description && <div className="text-sm text-muted-foreground">{description}</div>}
    </div>
  );
}

/** Segmented control: one pill per option, the current one raised. */
export function Segmented({ options, label }: { options: { href: string; label: string; active: boolean }[]; label: string }) {
  return (
    <nav aria-label={label} className="flex max-w-full overflow-x-auto rounded-full bg-muted p-1 text-sm [scrollbar-width:none]">
      {options.map((o) => (
        <Link key={o.label} href={o.href} aria-current={o.active ? "page" : undefined}
          className={cn("shrink-0 rounded-full px-4 py-1.5 whitespace-nowrap text-muted-foreground", o.active && "bg-card font-medium text-primary shadow-sm")}>
          {o.label}
        </Link>
      ))}
    </nav>
  );
}
