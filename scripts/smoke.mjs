// End-to-end smoke test of auth + object storage through the running app.
// Usage: npm start (or dev), then: npm run smoke   [BASE_URL defaults to http://localhost:3000]
import assert from "node:assert/strict";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const jar = new Map();
const log = (step, detail) => console.log(`✓ ${step}${detail ? `: ${detail}` : ""}`);

async function api(path, { auth = true, ...init } = {}) {
  const headers = new Headers(init.headers);
  headers.set("Origin", BASE);
  if (auth && jar.size) headers.set("Cookie", [...jar].map(([k, v]) => `${k}=${v}`).join("; "));
  const res = await fetch(BASE + path, { ...init, headers });
  for (const c of res.headers.getSetCookie()) {
    const [pair] = c.split(";");
    const i = pair.indexOf("=");
    jar.set(pair.slice(0, i), pair.slice(i + 1));
  }
  return res;
}
const json = (body) => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

// --- Auth ---
assert.equal((await api("/api/files?key=x", { auth: false })).status, 401);
log("auth: unauthenticated /api/files rejected", "401");

const email = `smoke+${Date.now()}@example.com`;
let res = await api("/api/auth/sign-up/email", json({ email, password: "smoke-test-Pass-123", name: "Smoke Test" }));
assert.equal(res.status, 200, await res.clone().text());
res = await api("/api/auth/get-session");
const session = await res.json();
assert.equal(session?.user?.email, email);
log("auth: sign-up + get-session", `user ${session.user.id}`);

// --- Object storage ---
const content = `hello from smoke test ${Date.now()}`;
res = await api("/api/files?name=hello.txt", { method: "POST", headers: { "Content-Type": "text/plain" }, body: content });
assert.equal(res.status, 201, await res.clone().text());
const { key } = await res.json();
res = await api(`/api/files?key=${encodeURIComponent(key)}`);
assert.equal(await res.text(), content);
log("storage: upload + download round-trip", key);
assert.equal((await api(`/api/files?key=${encodeURIComponent("users/someone-else/x.txt")}`)).status, 404);
log("storage: other user's key denied", "404");

// --- Sign out ---
assert.equal((await api("/api/auth/sign-out", json({}))).status, 200);
for (const [k, v] of jar) if (!v) jar.delete(k); // drop cookies the response cleared
assert.equal((await api("/api/files?key=x")).status, 401);
log("auth: sign-out ends session", "401 afterwards");
