import { attachDatabasePool } from "@vercel/functions";
import { Pool } from "pg";

// Pooled DATABASE_URL + node-postgres on Vercel Fluid compute, per Neon's driver guidance.
// verify-full keeps today's TLS checks and silences pg's sslmode warning.
export const pool = new Pool({
  connectionString: process.env.DATABASE_URL!.replace("sslmode=require", "sslmode=verify-full"),
  max: 5,
});
attachDatabasePool(pool);
