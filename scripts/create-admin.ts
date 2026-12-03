// Creates (or promotes) the platform super admin on one branch. Run once per branch.
// Usage: npm run create-admin -- you@example.com "Your Name"
//   prod: node --env-file=.env.prod scripts/create-admin.ts you@example.com "Your Name"
// Signs up through Neon Auth (the Console's "Create user" can fail), then sets role = 'admin'.
import { stdin, stdout } from "node:process";
import { createInterface } from "node:readline/promises";
import pg from "pg";
import { appUrl } from "../src/lib/email.ts";

const [email, name = "Super Admin"] = process.argv.slice(2);
if (!email) throw new Error('usage: create-admin <email> ["name"]');

const rl = createInterface({ input: stdin, output: stdout });
const password = process.env.ADMIN_PASSWORD ?? (await rl.question("Password (min 8 chars): "));
rl.close();
if (password.length < 8) throw new Error("password must be at least 8 characters");

// Origin must be a trusted origin of this branch's Neon Auth (localhost on dev, the app URL on prod).
const res = await fetch(`${process.env.NEON_AUTH_BASE_URL}/sign-up/email`, {
  method: "POST",
  headers: { "content-type": "application/json", origin: appUrl() },
  body: JSON.stringify({ email, password, name }),
});
const body = await res.json().catch(() => ({}));
if (!res.ok && body.code !== "USER_ALREADY_EXISTS") throw new Error(`sign-up failed (${res.status}): ${JSON.stringify(body)}`);
if (!res.ok) console.log("user already exists, password unchanged; promoting it");

const client = new pg.Client({ connectionString: process.env.DATABASE_URL_UNPOOLED });
await client.connect();
const { rowCount } = await client.query(`update neon_auth."user" set role = 'admin' where lower(email) = lower($1)`, [email]);
await client.end();
if (!rowCount) throw new Error(`no neon_auth user ${email} in this database: is DATABASE_URL_UNPOOLED the same branch as NEON_AUTH_BASE_URL?`);
console.log(`${email} is now super admin on ${process.env.NEON_BRANCH ?? "this branch"}. Sign in, then open ${appUrl()}/admin`);
