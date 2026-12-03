import assert from "node:assert/strict";
import { test } from "node:test";
import { ALL_PERMISSIONS, withRequirements } from "./permissions.ts";

// The catalog vs the `permissions` table is checked against the real DB by `npm run db:check`.

test("every permission is resource:action", () => {
  for (const p of ALL_PERMISSIONS) assert.match(p, /^[a-z-]+:[a-z-]+$/);
});

test("an action adds its resource's view; unknown keys dropped; catalog order kept", () => {
  assert.deepEqual(withRequirements(["customers:export", "nope"]), ["customers:view", "customers:export"]);
  assert.deepEqual(withRequirements(["my-bookings:update"]), ["my-bookings:view", "my-bookings:update"]);
  assert.deepEqual(withRequirements(["roles:manage", "members:invite"]), ["members:view", "members:invite", "roles:view", "roles:manage"]);
  assert.deepEqual(withRequirements([]), []);
});
