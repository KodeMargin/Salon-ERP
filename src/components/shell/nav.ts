import {
  BarChart3, CalendarDays, CircleUserRound, Clock, CreditCard, Gauge, HandCoins, KeyRound, Layers, LayoutDashboard, ListChecks, Package, Scissors, ShoppingCart,
  ScrollText, Settings, ShieldCheck, Store, UserCog, UserRound, Users, type LucideIcon,
} from "lucide-react";
import type { Permission } from "@/lib/auth/permissions";
import type { Feature } from "@/lib/features";

/** One sidebar entry. Visible when the user holds any of `any` (if set) AND `feature` (if set) is enabled. */
export type NavItem = { href: string; label: string; icon: LucideIcon; group?: string; any?: Permission[]; feature?: Feature; exact?: boolean };

const bookings: Permission[] = ["bookings:view", "my-bookings:view"];

/** Salon app. Pages still call requirePermission()/requireFeature() and RLS guards the data: this only decides what to show. */
export const APP_NAV: NavItem[] = [
  { href: "/app", label: "Dashboard", icon: LayoutDashboard, exact: true },
  { href: "/app/calendar", label: "Calendar", icon: CalendarDays, group: "Schedule", any: bookings, feature: "bookings" },
  { href: "/app/bookings", label: "Bookings", icon: ListChecks, group: "Schedule", any: bookings, feature: "bookings" },
  // Shown to anyone who works bookings; the page itself says so when a login has no staff profile.
  { href: "/app/me", label: "My time", icon: Clock, group: "Schedule", any: ["my-bookings:view"], feature: "bookings" },
  { href: "/app/customers", label: "Customers", icon: Users, group: "Clients", any: ["customers:view"], feature: "customers" },
  // Checkout, Sales and Cash drawer are tabs inside (src/app/app/pos/layout.tsx).
  { href: "/app/pos", label: "POS", icon: ShoppingCart, group: "Sales", any: ["sales:create", "sales:view", "cash:close"], feature: "pos" },
  { href: "/app/services", label: "Services", icon: Scissors, group: "Catalogue", any: ["services:view"], feature: "services" },
  { href: "/app/inventory", label: "Inventory", icon: Package, group: "Catalogue", any: ["inventory:manage"], feature: "inventory" },
  { href: "/app/staff", label: "Staff", icon: UserRound, group: "Catalogue", any: ["staff:view"], feature: "staff" },
  { href: "/app/reports", label: "Reports", icon: BarChart3, group: "Salon", any: ["reports:view", "reports:sales"], feature: "reports" },
  { href: "/app/commission", label: "Commission & tips", icon: HandCoins, group: "Salon", any: ["commission:manage"], feature: "commission" },
  { href: "/app/team", label: "Team", icon: ShieldCheck, group: "Salon", any: ["members:view", "roles:view"] },
  { href: "/app/settings", label: "Settings", icon: Settings, group: "Salon", any: ["settings:view", "features:manage"] },
  { href: "/app/audit", label: "Audit log", icon: ScrollText, group: "Salon", any: ["audit:view"], feature: "audit_log" },
  // Everyone: their photo, and with a staff profile the name, bio and services customers see.
  { href: "/app/profile", label: "Profile", icon: CircleUserRound, group: "You" },
];

/** Platform admin console; the whole area is behind requireAdmin(). */
export const ADMIN_NAV: NavItem[] = [
  { href: "/admin", label: "Overview", icon: LayoutDashboard, exact: true },
  { href: "/admin/tenants", label: "Salons", icon: Store, group: "Business" },
  { href: "/admin/billing", label: "Billing", icon: CreditCard, group: "Business" },
  { href: "/admin/plans", label: "Plans", icon: Layers, group: "Business" },
  { href: "/admin/usage", label: "Usage", icon: Gauge, group: "Business" },
  { href: "/admin/reports", label: "Reports", icon: BarChart3, group: "Business" },
  { href: "/admin/calendar", label: "Calendar", icon: CalendarDays, group: "Business" },
  { href: "/admin/users", label: "Users", icon: Users, group: "Access" },
  { href: "/admin/admins", label: "Platform admins", icon: UserCog, group: "Access" },
  { href: "/admin/roles", label: "Role templates", icon: KeyRound, group: "Access" },
  { href: "/admin/audit", label: "Audit log", icon: ScrollText, group: "System" },
  { href: "/admin/settings", label: "Settings", icon: Settings, group: "System" },
];

export const NAVS = { app: APP_NAV, admin: ADMIN_NAV };

/** Runs on the server; only these hrefs reach the client. */
export const visibleHrefs = (nav: NavItem[], can: (p: Permission) => boolean, hasFeature: (f: Feature) => boolean = () => true) =>
  nav.filter((i) => (!i.any || i.any.some(can)) && (!i.feature || hasFeature(i.feature))).map((i) => i.href);

export const isActive = (item: NavItem, pathname: string) =>
  item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`);
