// The permission catalog: resource:action strings (the AMS model). The Owner role holds all of them.
//
// Adding a permission touches all of these:
//   1. PERMISSIONS below.
//   2. A migration that inserts it into `permissions` (and grants it to existing roles if they should have it).
//   3. seed_roles() in that migration, if the built-in roles get it.
//   4. requirePermission() on the pages/actions it gates, can() in the UI, and RLS if it guards data.
// `npm run db:check` fails when this list and the `permissions` table differ.
// No imports: tests and db/check-rls.mjs load this file directly.

export const PERMISSIONS = {
  "bookings:view": { group: "Bookings", label: "See all bookings", description: "Every staff member’s bookings in the calendar, list and dashboard." },
  "bookings:create": { group: "Bookings", label: "Create bookings", description: "Walk-in and phone bookings." },
  "bookings:update": { group: "Bookings", label: "Change bookings", description: "Reschedule, set any status, internal notes." },
  "bookings:cancel": { group: "Bookings", label: "Cancel bookings", description: "Cancel, and undo a cancellation. The customer is emailed." },
  "my-bookings:view": { group: "Own bookings", label: "See own bookings", description: "Bookings on the staff profile linked to their login." },
  "my-bookings:update": { group: "Own bookings", label: "Mark own bookings", description: "Mark their own bookings completed or no-show." },
  "customers:view": { group: "Customers", label: "See customers", description: "Customer list, profiles and visit history." },
  "customers:update": { group: "Customers", label: "Edit customers", description: "Customer profile, photo, preferences, notes, alerts, formulas and marketing consent." },
  "customers:delete": { group: "Customers", label: "Erase customers", description: "Permanently erase a customer’s personal data (GDPR), and merge duplicate customers." },
  "customers:export": { group: "Customers", label: "Export customers", description: "Download every customer as a CSV file." },
  "services:view": { group: "Services", label: "See services", description: "The service list with prices and durations." },
  "services:manage": { group: "Services", label: "Manage services", description: "Add, edit, reorder, hide and delete services, add-ons, packages and resources." },
  "prices:update": { group: "Services", label: "Change prices", description: "Service and package prices, and prices by stylist level." },
  "staff:view": { group: "Staff", label: "See staff", description: "Staff profiles, hours and time off." },
  "staff:manage": { group: "Staff", label: "Manage staff", description: "Add, edit and delete staff, their services, hours and time off; approve time off; fix attendance (logged)." },
  "commission:manage": { group: "Staff", label: "Manage commission", description: "Commission rules per staff member, and the commission and tips report." },
  "settings:view": { group: "Settings", label: "See settings", description: "Salon profile, opening hours, booking rules, closures." },
  "settings:update": { group: "Settings", label: "Change settings", description: "Edit the salon profile, opening hours, booking rules and closures." },
  "features:manage": { group: "Settings", label: "Manage features", description: "Enable or disable salon features included in your plan." },
  "reports:view": {
    group: "Reports",
    label: "See salon figures",
    description: "Dashboard totals, and the appointment and client reports: every booking, no-shows, occupancy, new and top clients.",
  },
  "reports:sales": {
    group: "Reports",
    label: "See money reports",
    description: "Sales, staff performance, stock, tax and day-end reports, and sales on the dashboard: every sale, payment and drawer.",
  },
  "members:view": { group: "Team", label: "See the team", description: "Who has a login and with which role." },
  "members:invite": { group: "Team", label: "Invite people", description: "Send and revoke invites." },
  "members:update": { group: "Team", label: "Change people’s roles", description: "Give team members another role (never Owner)." },
  "members:remove": { group: "Team", label: "Remove people", description: "Take away someone’s access to the salon." },
  "roles:view": { group: "Team", label: "See roles", description: "Roles, what each can do, and their change history." },
  "roles:manage": {
    group: "Team",
    label: "Manage roles",
    description: "Create, edit and delete roles. Admin-level: can grant any permission except Owner.",
  },
  "sales:view": { group: "Sales", label: "See sales", description: "Sales, receipts, gift cards and what clients owe." },
  "sales:create": { group: "Sales", label: "Check out", description: "Take payment for visits and walk-in sales, sell gift cards, take tips and balance payments." },
  "sales:discount": { group: "Sales", label: "Give discounts", description: "Discounts at checkout, up to the salon’s discount limit." },
  "sales:discount-over-limit": { group: "Sales", label: "Approve large discounts", description: "Discounts above the salon’s limit. Each one is logged." },
  "sales:refund": { group: "Sales", label: "Refund and void", description: "Void a sale on the day, refund lines after. Each one is logged with its reason." },
  "cash:close": { group: "Sales", label: "Run the cash drawer", description: "Open the drawer, add or take out cash, count and close it, see the day’s takings." },
  "inventory:manage": { group: "Inventory", label: "Manage stock", description: "Products, suppliers, stock in and adjustments, low-stock list." },
  "audit:view": {
    group: "Audit",
    label: "See the audit log",
    description: "Price changes, cancelled bookings, customer edits and erasures, voided and refunded sales, large discounts, attendance fixes: who did what, before and after.",
  },
} satisfies Record<string, { group: string; label: string; description: string }>;

export type Permission = keyof typeof PERMISSIONS;
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];

/** Keeps known permissions in catalog order and adds `<resource>:view` to any other action on that resource. */
export function withRequirements(perms: string[]): Permission[] {
  const set = new Set(perms.filter((p): p is Permission => p in PERMISSIONS));
  for (const p of set) {
    const view = `${p.split(":")[0]}:view`;
    if (view in PERMISSIONS) set.add(view as Permission);
  }
  return ALL_PERMISSIONS.filter((p) => set.has(p));
}
