"use client";

import { ExternalLink, Menu, Moon, PanelLeftClose, PanelLeftOpen, Search, Sun } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { NAVS, isActive } from "./nav";

type Props = {
  nav: keyof typeof NAVS;
  /** Already permission-filtered on the server (visibleHrefs). */
  hrefs: string[];
  /** logo: the salon's logo URL; without one, a monogram tile stands in. */
  brand: { title: string; subtitle?: string; href: string; logo?: string | null };
  /** The header's context, e.g. today's date. */
  title: string;
  /** Header search box: a plain GET form, e.g. to /app/customers?q=. */
  search?: { action: string; placeholder: string };
  /** Pinned under the nav, e.g. the public booking page. */
  external?: { href: string; label: string };
  /** From the `sidebar` cookie, so the first paint is already right. */
  collapsed: boolean;
  /** From the `theme` cookie, for the same reason. */
  dark: boolean;
  actions?: ReactNode;
  userMenu: ReactNode;
  banners?: ReactNode;
  children: ReactNode;
};

/** Warm canvas with a brand wash, a floating white sidebar panel on the left, borderless header, pages as raised white panels. Below md the sidebar moves into a drawer. */
export function AppShell({ nav, hrefs, brand, title, search, external, collapsed: initial, dark: initialDark, actions, userMenu, banners, children }: Props) {
  const [collapsed, setCollapsed] = useState(initial);
  const [drawer, setDrawer] = useState(false);
  const toggle = () => {
    document.cookie = `sidebar=${collapsed ? "open" : "collapsed"}; path=/; max-age=31536000; samesite=lax`;
    setCollapsed(!collapsed);
  };
  const [dark, setDark] = useState(initialDark);
  const toggleTheme = () => {
    document.cookie = `theme=${dark ? "light" : "dark"}; path=/; max-age=31536000; samesite=lax`;
    setDark(!dark);
  };
  const links = { nav, hrefs, brand, external };

  return (
    <div className={cn("console flex min-h-dvh w-full bg-background text-foreground", dark && "dark")}>
      <a href="#main" className="sr-only z-50 rounded-lg bg-card px-4 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2">Skip to content</a>
      <aside className={cn("sticky top-3 my-3 ml-3 hidden h-[calc(100dvh-1.5rem)] shrink-0 self-start flex-col rounded-2xl bg-sidebar shadow-panel text-sidebar-foreground transition-[width] md:flex", collapsed ? "w-16" : "w-64")}>
        <SidebarBody {...links} collapsed={collapsed} />
        <div className={cn("flex px-3 pb-4", collapsed && "justify-center px-0")}>
          <Button variant="ghost" size="icon" className="text-sidebar-foreground/60 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground dark:hover:bg-sidebar-accent" onClick={toggle} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
            {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
          </Button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-2 bg-background/90 px-4 backdrop-blur md:px-6">
          <Sheet open={drawer} onOpenChange={setDrawer}>
            <SheetTrigger render={<Button variant="ghost" size="icon" className="md:hidden" aria-label="Open menu" />}>
              <Menu />
            </SheetTrigger>
            <SheetContent side="left" className="w-72 gap-0 bg-sidebar p-0 text-sidebar-foreground">
              <SheetTitle className="sr-only">Menu</SheetTitle>
              <SidebarBody {...links} collapsed={false} onNavigate={() => setDrawer(false)} />
            </SheetContent>
          </Sheet>
          <p className="truncate text-sm font-medium text-muted-foreground">{title}</p>
          <div className="ml-auto flex items-center gap-2">
            {search && (
              <form action={search.action} role="search" className="relative hidden lg:block">
                <Search strokeWidth={1.5} className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                <input
                  name="q"
                  type="search"
                  placeholder={search.placeholder}
                  aria-label={search.placeholder}
                  className="h-9 w-64 rounded-full bg-card pr-4 pl-9 text-sm shadow-panel outline-none transition-shadow placeholder:text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring/30"
                />
              </form>
            )}
            {actions}
            <Button variant="ghost" size="icon" className="text-muted-foreground" onClick={toggleTheme} aria-label={dark ? "Switch to light mode" : "Switch to dark mode"} title={dark ? "Light mode" : "Dark mode"}>
              {dark ? <Sun /> : <Moon />}
            </Button>
            {userMenu}
          </div>
        </header>
        {banners && <div className="grid gap-2 px-4 md:px-6">{banners}</div>}
        <main id="main" className="flex-1 px-4 pt-2 pb-6 md:px-6">
          <div className="w-full max-w-[1600px]">{children}</div>
        </main>
      </div>
    </div>
  );
}

function SidebarBody({ nav, hrefs, brand, external, collapsed, onNavigate }: Pick<Props, "nav" | "hrefs" | "brand" | "external"> & { collapsed: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  const items = NAVS[nav].filter((i) => hrefs.includes(i.href));
  const item = (active: boolean) => cn(
    "relative flex h-9 items-center gap-2.5 rounded-lg px-3 text-sm transition-colors",
    active
      ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground shadow-[inset_0_1px_0_rgb(255_255_255/0.05)] before:absolute before:inset-y-2 before:-left-3 before:w-[3px] before:rounded-r-full before:bg-sidebar-primary [&>svg]:text-sidebar-primary"
      : "text-sidebar-foreground/80 hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground",
    collapsed && "justify-center px-0",
  );

  return (
    <>
      <Link href={brand.href} onClick={onNavigate} title={brand.title} className={cn("flex h-20 shrink-0 items-center gap-3 border-b border-sidebar-border px-5", collapsed && "justify-center px-0")}>
        {brand.logo ? (
          // eslint-disable-next-line @next/next/no-img-element -- any https host, set per salon
          <img src={brand.logo} alt="" width={40} height={40} className="size-10 shrink-0 rounded-xl object-cover ring-1 ring-foreground/[0.07]" />
        ) : (
          <span aria-hidden className="surface-brand grid size-10 shrink-0 place-items-center rounded-xl font-heading text-xl font-medium">{brand.title.charAt(0).toUpperCase()}</span>
        )}
        {!collapsed && (
          <span className="grid min-w-0 gap-0.5 leading-tight">
            <span className="truncate font-heading text-lg font-medium text-sidebar-accent-foreground">{brand.title}</span>
            {brand.subtitle && <span className="truncate text-xs text-sidebar-foreground/60">{brand.subtitle}</span>}
          </span>
        )}
      </Link>

      <nav aria-label="Main" className="grid flex-1 content-start gap-0.5 overflow-y-auto px-3 pt-4 pb-2">
        {items.map((it, i) => {
          const Icon = it.icon;
          const active = isActive(it, pathname);
          return (
            <Link
              key={it.href}
              href={it.href}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              title={collapsed ? it.label : undefined}
              // A little air between groups instead of headings, as in the design.
              className={cn(item(active), i > 0 && it.group !== items[i - 1].group && "mt-4")}
            >
              <Icon strokeWidth={1.5} className="size-4 shrink-0" />
              <span className={collapsed ? "sr-only" : "truncate"}>{it.label}</span>
            </Link>
          );
        })}
      </nav>

      {external && (
        <div className="px-3 pb-2">
          <a href={external.href} target="_blank" rel="noreferrer" title={collapsed ? external.label : undefined} className={cn(item(false), "text-sidebar-foreground/60")}>
            <ExternalLink strokeWidth={1.5} className="size-4 shrink-0" />
            <span className={collapsed ? "sr-only" : "truncate"}>{external.label}</span>
          </a>
        </div>
      )}
    </>
  );
}
