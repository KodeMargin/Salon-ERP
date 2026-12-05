// Runs db/migrations/NNN_*.sql in order, each in its own transaction, over the direct (unpooled)
// connection as Neon recommends for DDL. Applied files are recorded in schema_migrations.
import { readdirSync, readFileSync } from "node:fs";
import pg from "pg";

const dir = new URL("./migrations/", import.meta.url);
const client = new pg.Client({ connectionString: process.env.DATABASE_URL_UNPOOLED });
await client.connect();
// 015 onwards encrypt columns with the app's key (src/lib/db.ts); without it they fail rather than store plaintext.
if (process.env.DATA_KEY) await client.query("select set_config('app.data_key', $1, false)", [process.env.DATA_KEY]);
await client.query(
  "create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())",
);
const { rows } = await client.query("select name from schema_migrations");
const applied = new Set(rows.map((r) => r.name));

try {
  for (const name of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    if (applied.has(name)) continue;
    await client.query("begin");
    try {
      await client.query(readFileSync(new URL(name, dir), "utf8"));
      await client.query("insert into schema_migrations (name) values ($1)", [name]);
      await client.query("commit");
    } catch (e) {
      await client.query("rollback");
      throw new Error(`${name} failed: ${e.message}`, { cause: e });
    }
    console.log(`applied ${name}`);
  }
} finally {
  await client.end();
}
console.log("migrations up to date");
