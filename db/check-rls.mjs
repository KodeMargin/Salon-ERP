// Tenant isolation + constraint check against the migrated DB. Everything runs in one transaction
// that is rolled back, so it leaves nothing behind. Usage: npm run db:check
import assert from "node:assert/strict";
import pg from "pg";
import { ALL_PERMISSIONS } from "../src/lib/auth/permissions.ts";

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
  // The AMS PermissionSeedingTests: code catalog and DB catalog must be the same list.
  assert.deepEqual((await c.query("select name from permissions order by name")).rows.map((r) => r.name), [...ALL_PERMISSIONS].sort());
  ok("permission catalog matches src/lib/auth/permissions.ts");
  const user = (name) =>
    one(`insert into neon_auth."user" (name, email, "emailVerified") values ($1, $1 || '@rls.test', false) returning id`, [name]).then((r) => r.id);
  const [ownerA, ownerB, staffUser, deskUser, teamUser] =
    [await user("owner-a"), await user("owner-b"), await user("staff-a"), await user("desk-a"), await user("team-a")];

  const tenant = (slug) => one("insert into tenants (slug, name) values ($1, $1) returning id", [slug]).then((r) => r.id);
  const [A, B] = [await tenant("rls-test-a"), await tenant("rls-test-b")];
  const svc = (t) => one("insert into services (tenant_id, name, duration_min) values ($1, 'Cut', 30) returning id", [t]).then((r) => r.id);
  const stf = (t, n) => one("insert into staff (tenant_id, name) values ($1, $2) returning id", [t, n]).then((r) => r.id);
  const [svcA, svcB, s1, s2, sB] = [await svc(A), await svc(B), await stf(A, "s1"), await stf(A, "s2"), await stf(B, "sB")];
  const cust = (await one("insert into customers (tenant_id, name) values ($1, 'Cust') returning id", [A])).id;
  assert.deepEqual((await c.query("select name from roles where tenant_id = $1 order by name", [A])).rows.map((r) => r.name),
    ["Manager", "Owner", "Receptionist", "Stylist"]);
  ok("new salon gets the default roles");
  const roleId = async (t, name) => (await one("select id from roles where tenant_id = $1 and name = $2", [t, name])).id;
  const teamRole = (await one("insert into roles (tenant_id, name) values ($1, 'Team admin') returning id", [A])).id;
  await c.query(
    "insert into role_permissions (tenant_id, role_id, permission) select $1, $2, unnest($3::text[])",
    [A, teamRole, ["members:view", "members:update", "roles:view", "roles:manage"]]);
  await c.query(
    `insert into tenant_members (tenant_id, user_id, role_id, staff_id) values
       ($1, $2, $3, null), ($4, $5, $6, null), ($1, $7, $8, $9), ($1, $10, $11, null), ($1, $12, $13, null)`,
    [A, ownerA, await roleId(A, "Owner"), B, ownerB, await roleId(B, "Owner"), staffUser, await roleId(A, "Stylist"), s1,
     deskUser, await roleId(A, "Receptionist"), teamUser, teamRole],
  );
  await fails("23503", "insert into role_permissions (tenant_id, role_id, permission) values ($1, $2, 'everything:all')", [A, teamRole]);
  ok("unknown permission rejected (FK to the catalog)");
  // An appointment with one service line ($6: the line's status, default confirmed).
  const booking = `with a as (insert into appointments (tenant_id, customer_id) values ($1, $2) returning id)
                   insert into bookings (tenant_id, appointment_id, customer_id, staff_id, service_id, start_at, end_at, price, status)
                   select $1, a.id, $2, $3, $4, $5, $5::timestamptz + interval '30 min', 0, coalesce($6, 'confirmed') from a`;
  await c.query(booking, [A, cust, s1, svcA, "2030-01-01T10:00Z", null]);
  await c.query(booking, [A, cust, s2, svcA, "2030-01-01T10:00Z", null]);

  // --- constraints (owner role) ---
  await fails("23503", booking, [A, cust, sB, svcA, "2030-01-02T10:00Z", null]);
  ok("cross-tenant staff_id rejected by composite FK");
  await fails("23P01", booking, [A, cust, s1, svcA, "2030-01-01T10:15Z", null]);
  ok("overlapping booking rejected (23P01)");
  await fails("23P01", booking, [A, cust, s1, svcA, "2030-01-01T10:15Z", "in_service"]);
  await c.query(booking, [A, cust, s1, svcA, "2030-01-01T10:15Z", "no_show"]);
  await c.query("delete from appointments where id = (select appointment_id from bookings where status = 'no_show' and staff_id = $1)", [s1]);
  ok("every status but cancelled / no_show holds the time");
  const cust2 = (await one("insert into customers (tenant_id, name) values ($1, 'Cust 2') returning id", [A])).id;
  await fails("23503", "update bookings set customer_id = $2 where staff_id = $1", [s1, cust2]);
  await c.query("update appointments set customer_id = $2 where id = (select appointment_id from bookings where staff_id = $1)", [s1, cust2]);
  assert.equal((await one("select customer_id from bookings where staff_id = $1", [s1])).customer_id, cust2);
  await c.query("update appointments set customer_id = $2 where customer_id = $1", [cust2, cust]);
  ok("a line's customer always equals its appointment's, and follows it");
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
  await c.query("insert into tax_rates (tenant_id, name, rate) values ($1, 'VAT', 18)", [A]);
  await fails("42501", "insert into tax_rates (tenant_id, name, rate) values ($1, 'VAT', 18)", [B]);
  ok("owner A adds tax rates to tenant A only");
  assert.equal((await c.query("select 1 from bookings")).rowCount, 2);
  ok("owner A sees all tenant A bookings");

  await asOwner();
  await as(staffUser);
  assert.deepEqual((await c.query("select staff_id from bookings")).rows.map((r) => r.staff_id), [s1]);
  assert.equal((await c.query("select 1 from appointments")).rowCount, 1);
  ok("staff sees only own bookings and their appointments");
  assert.equal((await c.query("update bookings set status = 'completed' where staff_id = $1", [s2])).rowCount, 0);
  assert.equal((await c.query("update bookings set status = 'completed' where staff_id = $1", [s1])).rowCount, 1);
  ok("staff updates only own bookings");
  await fails("42501", "insert into services (tenant_id, name, duration_min) values ($1, 'x', 30)", [A]);
  assert.equal((await c.query("select 1 from invites")).rowCount, 0);
  ok("staff can't write settings tables");
  assert.equal((await c.query("select 1 from customers")).rowCount, 1);
  await fails("42501", "insert into role_permissions (tenant_id, role_id, permission) values ($1, $2, 'bookings:view')", [A, await roleId(A, "Stylist")]);
  ok("stylist sees customers booked with them, can't grant themselves permissions");

  await asOwner();
  await as(deskUser);
  assert.equal((await c.query("select 1 from bookings")).rowCount, 2);
  assert.equal((await c.query(
    "update appointments set internal_note = 'x' where id in (select appointment_id from bookings where staff_id = $1)", [s2])).rowCount, 1);
  await c.query(booking, [A, cust, s2, svcA, "2030-01-03T10:00Z", null]);
  ok("receptionist sees, edits and creates every booking");
  await fails("42501", "insert into services (tenant_id, name, duration_min) values ($1, 'x', 30)", [A]);
  assert.equal((await c.query("update tenants set name = 'x' where id = $1", [A])).rowCount, 0);
  ok("receptionist can't write services or settings");
  for (const t of ["platform_settings", "platform_payments", "role_templates", "admin_audit", "sales", "sale_lines", "payments", "tips", "messages"]) await fails("42501", `select 1 from ${t}`);
  ok("salon logins can't read platform tables, the sales ledger (until POS) or the message log");
  await fails("42501", "insert into tax_rates (tenant_id, name, rate) values ($1, 'VAT', 18)", [A]);
  ok("receptionist can't add tax rates");

  await asOwner();
  await as(teamUser);
  await fails("42501", "update tenant_members set role_id = $2 where user_id = $1", [teamUser, await roleId(A, "Owner")]);
  assert.equal((await c.query("update tenant_members set role_id = $2 where user_id = $1", [ownerA, teamRole])).rowCount, 0);
  assert.equal((await c.query("update roles set name = 'x' where tenant_id = $1 and is_owner", [A])).rowCount, 0);
  await fails("42501", "insert into role_permissions (tenant_id, role_id, permission) values ($1, $2, 'bookings:view')", [A, await roleId(A, "Owner")]);
  assert.equal((await c.query("delete from roles where tenant_id = $1 and name = 'Manager'", [A])).rowCount, 0);
  ok("team manager can't grant, take away or edit the Owner role, nor delete a built-in role");
  await c.query("insert into role_permissions (tenant_id, role_id, permission) values ($1, $2, 'reports:view')", [A, teamRole]);
  await c.query("delete from role_permissions where role_id = $1 and permission = 'members:update'", [teamRole]);
  assert.deepEqual(
    (await c.query("select permission, action, actor from role_permission_audit where role_id = $1 and actor is not null order by id", [teamRole])).rows,
    [{ permission: "reports:view", action: "granted", actor: teamUser }, { permission: "members:update", action: "revoked", actor: teamUser }]);
  ok("every grant and revoke is audited with its actor");
  assert.equal((await c.query("update tenant_members set role_id = $2 where user_id = $1", [deskUser, await roleId(A, "Manager")])).rowCount, 0);
  ok("a revoked permission stops working at once (no stale sessions to expire)");
  await c.query("insert into role_permissions (tenant_id, role_id, permission) values ($1, $2, 'members:update')", [A, teamRole]);
  assert.equal((await c.query("update tenant_members set role_id = $2 where user_id = $1", [deskUser, await roleId(A, "Stylist")])).rowCount, 1);
  assert.equal((await c.query("select count(*)::int n from member_profiles($1)", [A])).rows[0].n, 4);
  assert.equal((await c.query("select count(*)::int n from member_profiles($1)", [B])).rows[0].n, 0);
  ok("team manager changes other roles, sees only their salon's member profiles");

  // --- audit log (1.05) ---
  await asOwner();
  await as(ownerA);
  await c.query("update services set price = 30 where id = $1", [svcA]);
  await c.query("update services set name = 'Cut & style' where id = $1", [svcA]); // not a price change: not logged
  await c.query("update bookings set status = 'cancelled' where id = (select id from bookings where staff_id = $1 limit 1)", [s2]);
  await c.query("update customers set notes = 'Likes tea' where id = $1", [cust]);
  const log = async () => (await c.query("select action, actor, before, after from audit_log where tenant_id = $1 order by id", [A])).rows;
  assert.deepEqual((await log()).map((r) => [r.action, r.actor]), [
    ["booking.deleted", null], // the no-show appointment deleted above, as the owner role (no login)
    ["service.price_changed", ownerA], ["booking.cancelled", ownerA], ["customer.updated", ownerA]]);
  assert.deepEqual((await log())[3].after, { notes: "Likes tea" });
  ok("deletes, price changes, cancellations and customer edits are logged with their actor");
  await fails("42501", "insert into audit_log (tenant_id, action, entity, entity_id) values ($1, 'x', 'x', $1)", [A]);
  await fails("42501", "select audit($1, 'x', 'x', $1, null, null, null)", [A]);
  ok("nobody writes the audit log except its triggers");
  await c.query("update customers set name = 'Deleted customer', notes = null, anonymised_at = now() where id = $1", [cust]);
  assert.deepEqual((await log()).filter((r) => r.action.startsWith("customer.")).map((r) => [r.action, r.before, r.after]),
    [["customer.updated", null, null], ["customer.erased", null, null]]);
  ok("erasing a customer blanks their audit entries");
  await asOwner();
  await as(deskUser);
  assert.equal((await c.query("select 1 from audit_log")).rowCount, 0);
  ok("the audit log needs audit:view");

  // --- services, calendar and booking (008) ---
  await asOwner();
  const room = (await one("insert into resources (tenant_id, name, quantity) values ($1, 'Room', 1) returning id", [A])).id;
  await c.query("insert into service_resources (tenant_id, service_id, resource_id) values ($1, $2, $3)", [A, svcA, room]);
  await c.query(booking, [A, cust, s1, svcA, "2030-02-01T10:00Z", null]);
  await fails("23P01", booking, [A, cust, s2, svcA, "2030-02-01T10:15Z", null]);
  ok("a room in use refuses a second booking even with another stylist (23P01)");
  await c.query("update resources set quantity = 2 where id = $1", [room]);
  await c.query(booking, [A, cust, s2, svcA, "2030-02-01T10:15Z", null]);
  const units = async () => (await c.query("select unit from booking_resources where resource_id = $1 order by unit", [room])).rows.map((r) => r.unit);
  assert.deepEqual(await units(), [0, 1]);
  await c.query("update bookings set status = 'no_show' where staff_id = $1 and start_at = '2030-02-01T10:00Z'", [s1]);
  assert.deepEqual(await units(), [1]);
  ok("a second unit takes the overlap; a no-show frees its unit");

  const menuUser = await user("menu-a");
  const menuRole = (await one("insert into roles (tenant_id, name) values ($1, 'Menu') returning id", [A])).id;
  await c.query("insert into role_permissions (tenant_id, role_id, permission) values ($1, $2, 'services:manage')", [A, menuRole]);
  await c.query("insert into tenant_members (tenant_id, user_id, role_id) values ($1, $2, $3)", [A, menuUser, menuRole]);
  assert.equal((await one("select count(*)::int n from role_permissions rp join roles r on r.id = rp.role_id where r.tenant_id = $1 and r.name = 'Manager' and permission = 'prices:update'", [A])).n, 1);
  ok("the seeded Manager can change prices");
  const level = (await one("insert into staff_levels (tenant_id, name) values ($1, 'Senior') returning id", [A])).id;
  await as(menuUser);
  assert.equal((await c.query("update services set duration_min = 45 where id = $1", [svcA])).rowCount, 1);
  await fails("42501", "update services set price = 1 where id = $1", [svcA]);
  await fails("42501", "insert into services (tenant_id, name, duration_min, price) values ($1, 'x', 30, 5)", [A]);
  await c.query("insert into services (tenant_id, name, duration_min) values ($1, 'x', 30)", [A]);
  await fails("42501", "insert into service_level_prices (tenant_id, service_id, level_id, price) values ($1, $2, $3, 9)", [A, svcA, level]);
  ok("services:manage edits services but not prices (prices:update)");

  await asOwner();
  await as(staffUser);
  const block = "insert into blocks (tenant_id, start_at, end_at) values ($1, '2030-03-01T10:00Z', '2030-03-01T11:00Z')";
  await fails("42501", block, [A]);
  await fails("42501", "insert into booking_resources (tenant_id, booking_id, resource_id, unit, start_at, end_at) select $1, id, $2, 5, start_at, end_at from bookings limit 1", [A, room]);
  ok("a stylist can't block time; nobody writes booking_resources but its trigger");
  await asOwner();
  await as(ownerA); // deskUser is a Stylist by now (team manager test above)
  await c.query(block, [A]);
  const visit = (await one("select appointment_id from bookings where staff_id = $1 and start_at = '2030-02-01T10:15Z'", [s2])).appointment_id;
  await c.query("update bookings set status = 'arrived' where appointment_id = $1", [visit]);
  assert.ok((await one("select arrived_at from appointments where id = $1", [visit])).arrived_at);
  ok("bookings:update blocks time; marking a visit arrived records the arrival time");

  await asOwner();
  await as("00000000-0000-0000-0000-000000000000");
  assert.equal((await c.query("select 1 from tenants")).rowCount, 0);
  ok("non-member sees nothing");
} finally {
  await c.query("rollback");
  await c.end();
}
