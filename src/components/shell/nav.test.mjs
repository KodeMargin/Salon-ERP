import assert from "node:assert/strict";
import { test } from "node:test";
import { ALL_PERMISSIONS } from "../../lib/auth/permissions.ts";
import { ALL_FEATURES } from "../../lib/features.ts";
import { ADMIN_NAV, APP_NAV, isActive, visibleHrefs } from "./nav.ts";

// Built-in role grants as seeded by seed_roles() (role_templates: 005_platform.sql, 008, 010_pos.sql, 011_staff_inventory.sql, 014_reports.sql).
const ROLES = {
  owner: ALL_PERMISSIONS,
  manager: ["bookings:view", "bookings:create", "bookings:update", "bookings:cancel", "my-bookings:view", "my-bookings:update",
    "customers:view", "customers:update", "customers:export", "services:view", "services:manage", "staff:view", "staff:manage",
    "settings:view", "reports:view", "reports:sales", "members:view", "roles:view",
    "sales:view", "sales:create", "sales:discount", "sales:discount-over-limit", "sales:refund", "cash:close", "inventory:manage"],
  receptionist: ["bookings:view", "bookings:create", "bookings:update", "bookings:cancel", "my-bookings:view", "my-bookings:update",
    "customers:view", "customers:update", "services:view", "staff:view", "sales:view", "sales:create", "sales:discount", "cash:close"],
  stylist: ["my-bookings:view", "my-bookings:update"],
  custom: ["customers:view"],
};
const seen = (perms) => visibleHrefs(APP_NAV, (p) => perms.includes(p));
const all = APP_NAV.map((i) => i.href);

test("each role sees exactly its sidebar", () => {
  assert.deepEqual(seen(ROLES.owner), all);
  assert.deepEqual(seen(ROLES.manager), all.filter((h) => h !== "/app/audit" && h !== "/app/commission"));
  assert.deepEqual(seen(ROLES.receptionist),
    ["/app", "/app/calendar", "/app/bookings", "/app/me", "/app/customers", "/app/pos", "/app/services", "/app/staff", "/app/profile"]);
  assert.deepEqual(seen(ROLES.stylist), ["/app", "/app/calendar", "/app/bookings", "/app/me", "/app/profile"]);
  assert.deepEqual(seen(ROLES.custom), ["/app", "/app/customers", "/app/profile"]);
  assert.deepEqual(seen([]), ["/app", "/app/profile"]); // everyone has a profile
});

test("every nav permission and feature is real", () => {
  for (const i of APP_NAV) {
    for (const p of i.any ?? []) assert.ok(ALL_PERMISSIONS.includes(p), p);
    if (i.feature) assert.ok(ALL_FEATURES.includes(i.feature), i.feature);
  }
});

test("disabled features hide their nav items even for Owner", () => {
  const off = new Set(["pos", "inventory", "commission"]);
  const hrefs = visibleHrefs(APP_NAV, () => true, (f) => !off.has(f));
  assert.ok(!hrefs.includes("/app/pos"));
  assert.ok(!hrefs.includes("/app/inventory"));
  assert.ok(!hrefs.includes("/app/commission"));
  assert.ok(hrefs.includes("/app/settings"));
  assert.ok(hrefs.includes("/app/calendar"));
});

test("active link: exact for the dashboards, prefix elsewhere", () => {
  const [dash, cal] = APP_NAV;
  assert.equal(isActive(dash, "/app"), true);
  assert.equal(isActive(dash, "/app/calendar"), false);
  assert.equal(isActive(cal, "/app/calendar"), true);
  assert.equal(isActive(cal, "/app/calendarx"), false);
  assert.equal(isActive(ADMIN_NAV[1], "/admin/tenants/123"), true);
});
