import assert from "node:assert/strict";
import { test } from "node:test";
import { SERVICE_MENU } from "./service-menu.ts";

test("salon menu: unique names, categories that fit, minutes the form accepts", () => {
  const names = SERVICE_MENU.flatMap((c) => c.services.map(([n]) => n.toLowerCase()));
  assert.equal(new Set(names).size, names.length, "addFromMenu skips duplicates by name, so the menu can't have any");
  assert.equal(new Set(SERVICE_MENU.map((c) => c.category)).size, SERVICE_MENU.length);
  for (const c of SERVICE_MENU) {
    assert.ok(c.category.length <= 50, c.category);
    for (const [n, m] of c.services) assert.ok(n.length <= 100 && m >= 5 && m <= 720 && m % 5 === 0, `${n} ${m}`);
  }
});
