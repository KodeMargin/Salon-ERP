import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";

// Instant navigation: a page reads the session and the database, so it needs its own Suspense boundary below the
// shared layout, or a click waits for the whole page (and next dev logs "encountered uncached data"). A loading.tsx
// next to the page is that boundary. Intercepted modals (@modal) bring their own.
test("every page that reads request data has a loading.tsx next to it", () => {
  const root = new URL(".", import.meta.url).pathname;
  const missing = ["app", "admin", "[slug]"].flatMap((area) =>
    readdirSync(join(root, area), { recursive: true })
      .filter((f) => f.endsWith("page.tsx") && !f.includes("@modal"))
      .map((f) => join(area, dirname(f)))
      .filter((dir) => !existsSync(join(root, dir, "loading.tsx"))));
  assert.deepEqual(missing, []);
});
