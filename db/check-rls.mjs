// Tenant isolation + constraint check against the migrated DB. Everything runs in one transaction
// that is rolled back, so it leaves nothing behind. Usage: npm run db:check
import assert from "node:assert/strict";
import pg from "pg";

const c = new pg.Client({ connectionString: process.env.DATABASE_URL_UNPOOLED });
await c.connect();
const one = async (sql, params) => (await c.query(sql, params)).rows[0];
const ok = (msg) => console.log(`✓ ${msg}`);

// Same switch as withUser() in src/lib/db.ts; "reset role" goes back to the owner.
const as = (userId) =>
  c.query("select set_config('role', 'app_user', true), set_config('app.user_id', $1, true)", [userId]);
const asOwner = () => c.query("reset role");

async function fails(code, sql, params) {
  await c.query("savepoint s");
  try {
    await c.query(sql, params);
    assert.fail(`expected ${code}: ${sql}`);
  } catch (e) {
    if (e.code !== code) throw e;
  } finally {
    await c.query("rollback to savepoint s");
  }
}

try {
  await c.query("begin");
  const user = (name) =>
    one(`insert into neon_auth."user" (name, email, "emailVerified") values ($1, $1 || '@rls.test', false) returning id`, [name]).then((r) => r.id);
  const [ownerA, ownerB, staffUser] = [await user("owner-a"), await user("owner-b"), await user("staff-a")];

  const tenant = (slug) => one("insert into tenants (slug, name) values ($1, $1) returning id", [slug]).then((r) => r.id);
  const [A, B] = [await tenant("rls-test-a"), await tenant("rls-test-b")];
  const svc = (t) => one("insert into services (tenant_id, name, duration_min) values ($1, 'Cut', 30) returning id", [t]).then((r) => r.id);
  const stf = (t, n) => one("insert into staff (tenant_id, name) values ($1, $2) returning id", [t, n]).then((r) => r.id);
  const [svcA, svcB, s1, s2, sB] = [await svc(A), await svc(B), await stf(A, "s1"), await stf(A, "s2"), await stf(B, "sB")];
  const cust = (await one("insert into customers (tenant_id, name) values ($1, 'Cust') returning id", [A])).id;
  await c.query(
    `insert into tenant_members (tenant_id, user_id, role, staff_id) values
       ($1, $2, 'owner', null), ($3, $4, 'owner', null), ($1, $5, 'staff', $6)`,
    [A, ownerA, B, ownerB, staffUser, s1],
  );
  const booking = `insert into bookings (tenant_id, customer_id, staff_id, service_id, start_at, end_at, price)
                   values ($1, $2, $3, $4, $5, $5::timestamptz + interval '30 min', 0)`;
  await c.query(booking, [A, cust, s1, svcA, "2030-01-01T10:00Z"]);
  await c.query(booking, [A, cust, s2, svcA, "2030-01-01T10:00Z"]);

  // --- constraints (owner role) ---
  await fails("23503", booking, [A, cust, sB, svcA, "2030-01-02T10:00Z"]);
  ok("cross-tenant staff_id rejected by composite FK");
  await fails("23P01", booking, [A, cust, s1, svcA, "2030-01-01T10:15Z"]);
  ok("overlapping booking rejected (23P01)");
  await fails("23514", "insert into tenants (slug, name) values ('login', 'x')");
  ok("reserved slug rejected");
  await fails("23514", "insert into customers (tenant_id, name, phone) values ($1, 'x', '0771234567')", [A]);
  ok("non-E.164 phone rejected");

  // --- RLS ---
  await as(ownerA);
  assert.deepEqual((await c.query("select id from services")).rows.map((r) => r.id), [svcA]);
  assert.equal((await c.query("select 1 from services where tenant_id = $1", [B])).rowCount, 0);
  assert.equal((await c.query("select 1 from tenants where id = $1", [B])).rowCount, 0);
  ok("owner A sees only tenant A, 0 rows of tenant B");
  await fails("42501", "insert into services (tenant_id, name, duration_min) values ($1, 'x', 30)", [B]);
  assert.equal((await c.query("update services set name = 'pwned' where id = $1", [svcB])).rowCount, 0);
  ok("owner A can't write to tenant B");
  assert.equal((await c.query("select 1 from bookings")).rowCount, 2);
  ok("owner A sees all tenant A bookings");

  await asOwner();
  await as(staffUser);
  assert.deepEqual((await c.query("select staff_id from bookings")).rows.map((r) => r.staff_id), [s1]);
  ok("staff sees only own bookings");
  assert.equal((await c.query("update bookings set status = 'completed' where staff_id = $1", [s2])).rowCount, 0);
  assert.equal((await c.query("update bookings set status = 'completed' where staff_id = $1", [s1])).rowCount, 1);
  ok("staff updates only own bookings");
  await fails("42501", "insert into services (tenant_id, name, duration_min) values ($1, 'x', 30)", [A]);
  assert.equal((await c.query("select 1 from invites")).rowCount, 0);
  ok("staff can't write settings tables");

  await asOwner();
  await as("00000000-0000-0000-0000-000000000000");
  assert.equal((await c.query("select 1 from tenants")).rowCount, 0);
  ok("non-member sees nothing");
} finally {
  await c.query("rollback");
  await c.end();
}
