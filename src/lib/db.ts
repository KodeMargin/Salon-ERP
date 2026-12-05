import { attachDatabasePool } from "@vercel/functions";
import { Pool, type PoolClient } from "pg";

// Pooled DATABASE_URL + node-postgres on Vercel Fluid compute, per Neon's driver guidance.
// verify-full keeps today's TLS checks and silences pg's sslmode warning.
// Using `pool` directly runs as the owner role and BYPASSES RLS: public pages and cron only,
// and always with `where tenant_id = $1`.
export const pool = new Pool({
  connectionString: process.env.DATABASE_URL!.replace("sslmode=require", "sslmode=verify-full"),
  max: 5,
});
attachDatabasePool(pool);

export type Db = Pick<PoolClient, "query">;

/** Runs fn in one transaction as app_user with RLS on for userId. Every /app query goes through here. */
export function withUser<T>(userId: string, fn: (client: PoolClient) => Promise<T>): Promise<T> {
  return transaction(async (client) => {
    // All settings are transaction-local, so they're gone before the pooled connection is reused.
    // app.data_key: seal()/unseal() of the encrypted customer fields (1.81, 015_platform_security.sql).
    await client.query(
      "select set_config('role', 'app_user', true), set_config('app.user_id', $1, true), set_config('app.data_key', $2, true)",
      [userId, dataKey()]);
    return fn(client);
  });
}

/** The key for encrypted columns and secrets. Throws when unset, so nothing is ever stored in the clear. */
export function dataKey() {
  const k = process.env.DATA_KEY;
  if (!k || k.length < 32) throw new Error("DATA_KEY must be set (32+ characters).");
  return k;
}

/** Puts the data key into an owner-role transaction() that reads encrypted columns (the data export). */
export const withDataKey = (c: Db) => c.query("select set_config('app.data_key', $1, true)", [dataKey()]);

/** One transaction as the owner role (bypasses RLS): public pages and cron, always filtered by tenant_id. */
export async function transaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("begin");
    const result = await fn(queued(client));
    await client.query("commit");
    return result;
  } catch (e) {
    await client.query("rollback").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

/**
 * pg 9 rejects a query sent while the client is busy, and pages here run Promise.all over one client.
 * This client's queries wait for the previous one; one connection runs them one at a time anyway.
 */
export function queued(client: PoolClient): PoolClient {
  let last: Promise<unknown> = Promise.resolve();
  const query = (...args: unknown[]) => (last = last.catch(() => {}).then(() => Reflect.apply(client.query, client, args)));
  return Object.assign(Object.create(client), { query });
}
