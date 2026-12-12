import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ALL_FEATURES,
  FEATURES,
  FEATURE_GROUPS,
  dependenciesOf,
  dependentsOf,
  resolveEntitledFeatures,
  resolveFeatures,
  withFeatureDependencies,
} from "./features.ts";

test("every feature dependency references a valid feature with no self-cycles", () => {
  for (const f of ALL_FEATURES) {
    const deps = dependenciesOf(f);
    for (const d of deps) {
      assert.ok(d in FEATURES, `${f} depends on unknown feature ${d}`);
      assert.notEqual(d, f, `${f} cannot depend on itself`);
    }
  }
  assert.equal(FEATURE_GROUPS.reduce((n, g) => n + g.features.length, 0), ALL_FEATURES.length);
});

test("resolveFeatures: all enabled by default when entitled", () => {
  assert.deepEqual(
    resolveFeatures({ platformDisabled: [], tenantFlags: ALL_FEATURES, tenantDisabled: [] }),
    ALL_FEATURES,
  );
});

test("resolveFeatures: global platform kill-switch disables feature and its dependents", () => {
  const active = resolveFeatures({
    platformDisabled: ["pos"],
    tenantFlags: ALL_FEATURES,
    tenantDisabled: [],
  });
  for (const off of ["pos", "cash_drawer", "gift_cards", "discounts", "commission"]) {
    assert.ok(!active.includes(off), `expected ${off} to be disabled`);
  }
  assert.ok(active.includes("bookings"));
  assert.ok(active.includes("staff"));
});

test("resolveFeatures: salon opt-out cascades transitively (services -> bookings -> online_booking -> site_builder)", () => {
  const active = resolveFeatures({
    platformDisabled: [],
    tenantFlags: ALL_FEATURES,
    tenantDisabled: ["services"],
  });
  for (const off of ["services", "bookings", "online_booking", "site_builder"]) {
    assert.ok(!active.includes(off), `expected ${off} to be disabled`);
  }
  assert.ok(active.includes("customers"));
});

test("resolveFeatures: salon cannot enable a feature excluded from tenantFlags", () => {
  const entitled = resolveEntitledFeatures({
    platformDisabled: [],
    tenantFlags: ["customers", "services"],
  });
  assert.deepEqual(entitled, ["customers", "services"]);
  const active = resolveFeatures({
    platformDisabled: [],
    tenantFlags: ["customers", "services"],
    tenantDisabled: ["customers"],
  });
  assert.deepEqual(active, ["services"]);
});

test("withFeatureDependencies adds transitive parents and drops unknown keys", () => {
  assert.deepEqual(withFeatureDependencies(["site_builder", "bogus"]), [
    "bookings",
    "online_booking",
    "site_builder",
    "services",
  ]);
});

test("dependentsOf finds transitive children", () => {
  assert.deepEqual(dependentsOf("bookings"), ["online_booking", "site_builder", "cancellation_policy"]);
  assert.deepEqual(dependentsOf("pos"), ["cash_drawer", "gift_cards", "discounts", "commission"]);
  assert.deepEqual(dependentsOf("inventory"), ["suppliers"]);
});
