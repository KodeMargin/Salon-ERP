// The system feature catalog: every toggleable module and capability in SalonERP.
//
// 3-layer governance:
//   1. Platform global kill-switch (`platform_settings.disabled_features`) - disables a feature everywhere.
//   2. Salon entitlements (`tenants.flags`, seeded from `plans.features`) - what the platform allows for a salon.
//   3. Salon self-service opt-outs (`tenants.disabled_features`) - what the salon Owner / `features:manage` disables.
//
// Disabling a parent feature cascades to its dependents at resolution time. Data is never deleted.
// No imports: tests and db/check-rls.mjs load this file directly.

export type FeatureDefinition = {
  group: string;
  label: string;
  description: string;
  dependsOn?: readonly string[];
};

export const FEATURES = {
  // Scheduling
  bookings: {
    group: "Scheduling",
    label: "Calendar & bookings",
    description: "Appointment calendar, bookings list, walk-in/phone bookings and staff schedule.",
    dependsOn: ["services"],
  },
  online_booking: {
    group: "Scheduling",
    label: "Online booking page & embed",
    description: "Public booking link (/{slug}), embeddable widget and online self-service booking.",
    dependsOn: ["bookings"],
  },
  site_builder: {
    group: "Scheduling",
    label: "Booking page customizer",
    description: "Theme, cover photo, gallery and section layout editor for the public booking page.",
    dependsOn: ["online_booking"],
  },
  cancellation_policy: {
    group: "Scheduling",
    label: "Late cancellation & no-show fees",
    description: "Set a cancellation notice window, display fees clearly on the booking page, and add late-cancel or no-show fees to a client's outstanding balance.",
    dependsOn: ["bookings"],
  },

  // Clients
  customers: {
    group: "Clients",
    label: "Customer directory & profiles",
    description: "Client profiles, visit history, notes, allergies and header customer search.",
  },
  customer_formulas: {
    group: "Clients",
    label: "Colour formulas & treatment notes",
    description: "Structured colour formulas and treatment records inside customer profiles.",
    dependsOn: ["customers"],
  },
  customer_self_update: {
    group: "Clients",
    label: "Client self-update links",
    description: "Shareable link allowing clients to update their own contact details and preferences.",
    dependsOn: ["customers"],
  },
  customer_export: {
    group: "Clients",
    label: "Customer CSV export",
    description: "Download the customer directory as a CSV file.",
    dependsOn: ["customers"],
  },

  // Point of Sale
  pos: {
    group: "Point of Sale",
    label: "Point of sale & sales",
    description: "Checkout register, receipts, invoices and client balances.",
  },
  cash_drawer: {
    group: "Point of Sale",
    label: "Cash drawer",
    description: "Open/close cash drawer, cash movements and end-of-day cash count.",
    dependsOn: ["pos"],
  },
  gift_cards: {
    group: "Point of Sale",
    label: "Gift cards",
    description: "Sell and redeem salon gift cards at checkout.",
    dependsOn: ["pos"],
  },
  discounts: {
    group: "Point of Sale",
    label: "Checkout discounts",
    description: "Apply discounts at checkout and configure salon discount limits.",
    dependsOn: ["pos"],
  },

  // Catalogue & Operations
  services: {
    group: "Catalogue",
    label: "Services, add-ons & packages",
    description: "Service menu, categories, add-ons, packages and resources.",
  },
  inventory: {
    group: "Catalogue",
    label: "Inventory & products",
    description: "Retail and professional stock tracking, low-stock alerts and POS product sales.",
  },
  suppliers: {
    group: "Catalogue",
    label: "Suppliers",
    description: "Supplier directory, contact details and linking products to suppliers.",
    dependsOn: ["inventory"],
  },
  staff: {
    group: "Catalogue",
    label: "Staff & attendance",
    description: "Staff profiles, working hours, time off and shift attendance.",
  },
  commission: {
    group: "Catalogue",
    label: "Commission & tips",
    description: "Per-staff commission rules, tips tracking and commission payout reports.",
    dependsOn: ["staff", "pos"],
  },

  // Reporting & Compliance
  reports: {
    group: "Reporting",
    label: "Analytics & reports",
    description: "Dashboard KPIs, appointment, sales, staff, stock, tax and day-end reports.",
  },
  audit_log: {
    group: "Reporting",
    label: "Salon audit log",
    description: "History of price changes, cancellations, refunds, customer edits and feature changes.",
  },

  // Messaging & Automation
  email_notifications: {
    group: "Messaging",
    label: "Automated customer emails",
    description: "Booking confirmations, reschedule/cancel notices, scheduled reminders and email templates.",
  },
  text_messages: {
    group: "Messaging",
    label: "SMS & WhatsApp messaging",
    description: "Text message channel configuration for booking confirmations and reminders.",
  },

  // Data & Security
  data_import: {
    group: "Data & Security",
    label: "Bulk CSV import",
    description: "Import clients, services, staff and products from CSV files.",
  },
  data_export: {
    group: "Data & Security",
    label: "Full data export (ZIP)",
    description: "Download all salon tables as CSV files in a single ZIP archive.",
  },
  pin_switching: {
    group: "Data & Security",
    label: "Shared front-desk PIN switching",
    description: "Quickly switch active staff member on a shared front-desk device using a PIN.",
  },
  idle_logout: {
    group: "Data & Security",
    label: "Automatic idle sign-out",
    description: "Automatically sign out inactive browser sessions after a configured number of minutes.",
  },
  support_access: {
    group: "Data & Security",
    label: "Consented support access",
    description: "Allow the salon owner to grant time-limited platform support access.",
  },
} satisfies Record<string, FeatureDefinition>;

export type Feature = keyof typeof FEATURES;
export const ALL_FEATURES = Object.keys(FEATURES) as Feature[];

export const FEATURE_GROUPS: { group: string; features: Feature[] }[] = (() => {
  const map = new Map<string, Feature[]>();
  for (const key of ALL_FEATURES) {
    const g = FEATURES[key].group;
    const list = map.get(g) ?? [];
    list.push(key);
    map.set(g, list);
  }
  return Array.from(map.entries(), ([group, features]) => ({ group, features }));
})();

export function isFeature(value: string): value is Feature {
  return value in FEATURES;
}

/** Direct dependencies of a feature. */
export function dependenciesOf(feature: Feature): Feature[] {
  const deps = (FEATURES[feature] as FeatureDefinition).dependsOn ?? [];
  return deps.filter(isFeature);
}

/** All features (transitively) that depend on `feature` and will stop working if `feature` is turned off. */
export function dependentsOf(feature: Feature): Feature[] {
  const result = new Set<Feature>();
  const queue: Feature[] = [feature];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const candidate of ALL_FEATURES) {
      if (!result.has(candidate) && dependenciesOf(candidate).includes(cur)) {
        result.add(candidate);
        queue.push(candidate);
      }
    }
  }
  return ALL_FEATURES.filter((f) => result.has(f));
}

/** Keeps known features in catalog order and adds any transitive parent dependencies they require. */
export function withFeatureDependencies(features: readonly string[]): Feature[] {
  const set = new Set<Feature>(features.filter(isFeature));
  let changed = true;
  while (changed) {
    changed = false;
    for (const f of [...set]) {
      for (const dep of dependenciesOf(f)) {
        if (!set.has(dep)) {
          set.add(dep);
          changed = true;
        }
      }
    }
  }
  return ALL_FEATURES.filter((f) => set.has(f));
}

/**
 * Computes which features are entitled by the platform (layers 1 + 2 + dependency cascade).
 * Used both to compute active features and to show salon owners which features their plan allows.
 */
export function resolveEntitledFeatures(input: {
  platformDisabled?: readonly string[] | null;
  tenantFlags?: readonly string[] | null;
}): Feature[] {
  const globalOff = new Set((input.platformDisabled ?? []).filter(isFeature));
  const entitled = new Set<Feature>(
    (input.tenantFlags ?? ALL_FEATURES).filter(isFeature).filter((f) => !globalOff.has(f)),
  );
  return cascadeDependencies(entitled);
}

/**
 * Computes the effective active features for a salon (all 3 layers + dependency cascade).
 */
export function resolveFeatures(input: {
  platformDisabled?: readonly string[] | null;
  tenantFlags?: readonly string[] | null;
  tenantDisabled?: readonly string[] | null;
}): Feature[] {
  const entitled = new Set<Feature>(resolveEntitledFeatures(input));
  for (const f of input.tenantDisabled ?? []) {
    if (isFeature(f)) entitled.delete(f);
  }
  return cascadeDependencies(entitled);
}

function cascadeDependencies(set: Set<Feature>): Feature[] {
  let changed = true;
  while (changed) {
    changed = false;
    for (const f of [...set]) {
      for (const dep of dependenciesOf(f)) {
        if (!set.has(dep)) {
          set.delete(f);
          changed = true;
          break;
        }
      }
    }
  }
  return ALL_FEATURES.filter((f) => set.has(f));
}
