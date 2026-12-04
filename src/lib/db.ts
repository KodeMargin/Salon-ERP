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
    // Both settings are transaction-local, so they're gone before the pooled connection is reused.
    await client.query("select set_config('role', 'app_user', true), set_config('app.user_id', $1, true)", [userId]);
    return fn(client);
  });
}

/** One transaction as the owner role (bypasses RLS): public pages and cron, always filtered by tenant_id. */
export async function transaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("begin");
    const result = await fn(client);
    await client.query("commit");
    return result;
  } catch (e) {
    await client.query("rollback").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}
