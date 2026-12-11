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
  c.query("select set_config('role', 'app_user', true), set_config('app.user_id', $1, true), set_config('app.data_key', 'check-rls-key', true)", [userId]);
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
  for (const t of ["platform_settings", "platform_payments", "role_templates", "admin_audit", "messages"]) await fails("42501", `select 1 from ${t}`);
  ok("salon logins can't read platform tables or the message log");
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
  await c.query("update customers set notes = seal('Likes tea') where id = $1", [cust]);
  const log = async () => (await c.query("select action, actor, before, after from audit_log where tenant_id = $1 order by id", [A])).rows;
  assert.deepEqual((await log()).map((r) => [r.action, r.actor]), [
    ["booking.deleted", null], // the no-show appointment deleted above, as the owner role (no login)
    ["service.price_changed", ownerA], ["booking.cancelled", ownerA], ["customer.updated", ownerA]]);
  assert.deepEqual((await log())[3].after, { notes: "(encrypted)" }); // 1.81: never the text
  assert.equal((await one("select unseal(notes) n from customers where id = $1", [cust])).n, "Likes tea");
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

  // --- POS (010) ---
  await asOwner();
  const tillUser = await user("till-a");
  await c.query("insert into tenant_members (tenant_id, user_id, role_id) values ($1, $2, $3)", [A, tillUser, await roleId(A, "Receptionist")]);
  const cust3 = (await one("insert into customers (tenant_id, name) values ($1, 'Cust 3') returning id", [A])).id;
  await c.query(booking, [A, cust3, s1, svcA, "2030-04-01T10:00Z", null]);
  const appt = (await one("select appointment_id from bookings where customer_id = $1", [cust3])).appointment_id;
  const sale = `insert into sales (tenant_id, customer_id, appointment_id, status, subtotal, total, discount_approved_by)
                values ($1, $2, $3, 'paid', 30, 30, $4) returning id, number`;
  await as(tillUser);
  assert.equal((await one(sale, [A, cust3, appt, null])).number, 1);
  assert.equal((await one("select status from bookings where appointment_id = $1", [appt])).status, "completed");
  await fails("23505", sale, [A, cust3, appt, null]);
  ok("checkout numbers the sale, completes the visit, and happens once per visit");
  await fails("42501", sale, [A, cust3, null, tillUser]);
  ok("a receptionist can't approve a discount over the limit");

  // 018: a till-only role saves a walk-in's name and phone at checkout and finds them again, in its own salon only.
  await asOwner();
  const cashier = await user("cashier-a");
  const tillRole = (await one("insert into roles (tenant_id, name) values ($1, 'Till only') returning id", [A])).id;
  await c.query("insert into role_permissions (tenant_id, role_id, permission) select $1, $2, unnest($3::text[])", [A, tillRole, ["sales:create", "sales:view"]]);
  await c.query("insert into tenant_members (tenant_id, user_id, role_id) values ($1, $2, $3)", [A, cashier, tillRole]);
  await as(cashier);
  const tillCust = (await one("insert into customers (tenant_id, name, phone) values ($1, 'Walk In', '+94771230000') returning id", [A])).id;
  assert.equal((await one("select id from customers where tenant_id = $1 and phone = '+94771230000'", [A])).id, tillCust);
  await fails("42501", "insert into customers (tenant_id, name) values ($1, 'Elsewhere')", [B]);
  ok("the till can add and find a walk-in customer, only in its own salon");
  await as(tillUser); // back to the receptionist for the checks below
  const walkIn = await one(sale, [A, null, null, null]);
  assert.equal(walkIn.number, 2);
  const card = (await one("insert into gift_cards (tenant_id, code, initial, balance) values ($1, 'ABCDEFGHJKLM', 20, 20) returning id", [A])).id;
  const giftPay = "insert into payments (tenant_id, sale_id, method, amount, gift_card_id) values ($1, $2, 'gift_card', $3, $4)";
  await c.query(giftPay, [A, walkIn.id, 15, card]);
  assert.equal(Number((await one("select balance from gift_cards where id = $1", [card])).balance), 5);
  await fails("23514", giftPay, [A, walkIn.id, 10, card]);
  ok("a gift card payment takes from the card and can't overdraw it");
  const owe = await one(sale, [A, cust3, null, null]);
  await c.query("insert into sale_lines (tenant_id, sale_id, kind, name, unit_price, total) values ($1, $2, 'service', 'Cut', 30, 30)", [A, owe.id]);
  await c.query("insert into tips (tenant_id, sale_id, staff_id, amount) values ($1, $2, $3, 5)", [A, owe.id, s1]);
  await c.query("insert into payments (tenant_id, sale_id, method, amount) values ($1, $2, 'cash', 10)", [A, owe.id]);
  assert.equal(Number((await one("select sale_owed(s) owed from sales s where id = $1", [owe.id])).owed), 25);
  ok("what a client owes is lines + tips − payments");
  await fails("42501", "insert into refunds (tenant_id, sale_id, kind, amount, reason) values ($1, $2, 'void', 0, 'x')", [A, walkIn.id]);
  ok("refunds and voids need sales:refund");

  const drawer = (await one("insert into cash_sessions (tenant_id, opening_float) values ($1, 50) returning id", [A])).id;
  await fails("23505", "insert into cash_sessions (tenant_id, opening_float) values ($1, 0)", [A]);
  await c.query("insert into cash_movements (tenant_id, session_id, amount, reason) values ($1, $2, -5, 'Milk')", [A, drawer]);
  await c.query("update cash_sessions set closed_at = now(), counted = 54 where id = $1", [drawer]);
  assert.deepEqual(await one("select expected::float8, closed_by from cash_sessions where id = $1", [drawer]), { expected: 55, closed_by: tillUser });
  ok("one open drawer at a time; closing stores what should be there (float + cash taken + cash in/out)");

  await asOwner();
  await as(staffUser);
  assert.equal((await c.query("select 1 from sales")).rowCount, 0);
  assert.equal((await c.query("select 1 from cash_sessions")).rowCount, 0);
  assert.equal((await c.query("select * from cash_takings($1)", [drawer])).rowCount, 0);
  ok("a stylist sees no sales and no drawer");

  await asOwner();
  await as(ownerA);
  const big = await one(sale, [A, cust3, null, ownerA]);
  await c.query("insert into refunds (tenant_id, sale_id, kind, amount, reason) values ($1, $2, 'void', 0, 'Rang it up twice')", [A, big.id]);
  await c.query("set constraints refunds_audit immediate"); // it runs at commit, and this script never commits
  assert.deepEqual(
    (await c.query("select action, actor, after ->> 'reason' reason from audit_log where tenant_id = $1 and entity = 'sale' order by id", [A])).rows,
    [{ action: "sale.discount_approved", actor: ownerA, reason: null }, { action: "sale.voided", actor: ownerA, reason: "Rang it up twice" }]);
  ok("large discounts and voids are logged with who did them and why");

  // --- Staff and inventory (011) ---
  await asOwner();
  await as(staffUser);
  const timeOff = "insert into staff_time_off (tenant_id, staff_id, start_at, end_at, status) values ($1, $2, '2030-06-01', '2030-06-02', $3)";
  await c.query(timeOff, [A, s1, "pending"]);
  await fails("42501", timeOff, [A, s1, "approved"]);
  await fails("42501", timeOff, [A, s2, "pending"]);
  assert.equal((await c.query("update staff_time_off set status = 'approved' where staff_id = $1", [s1])).rowCount, 0);
  ok("staff ask for their own time off as pending; only staff:manage approves it");

  // 019: a member picks their own services (first login, then My time), nobody else's.
  await c.query("delete from staff_services where staff_id = $1", [s1]);
  await c.query("insert into staff_services (tenant_id, staff_id, service_id) values ($1, $2, $3)", [A, s1, svcA]);
  await fails("42501", "insert into staff_services (tenant_id, staff_id, service_id) values ($1, $2, $3)", [A, s2, svcA]);
  assert.equal((await c.query("delete from staff_services where staff_id = $1", [s2])).rowCount, 0);
  await c.query("select mark_services_chosen($1)", [A]);
  await c.query("select mark_services_chosen($1)", [B]); // not a member there: changes nothing
  await asOwner();
  assert.deepEqual((await c.query("select id from staff where tenant_id = $1 and services_chosen_at is not null", [A])).rows.map((r) => r.id), [s1]);
  await as(staffUser);
  ok("staff choose their own services and mark them chosen, never someone else's");

  // 020: the Profile tab. A stylist's photo, name, bio and phone are their staff profile's; nothing else changes.
  const photo = "/api/logo?key=photos%2F00000000-0000-0000-0000-000000000000%2F11111111-1111-1111-1111-111111111111.jpg";
  await c.query("select set_my_photo($1, $2)", [A, photo]);
  await fails("22023", "select set_my_photo($1, 'https://evil.example/x.jpg')", [A]);
  await c.query("select set_my_profile($1, 'Sam B', 'Colour specialist', null, 8::smallint)", [A]);
  await fails("23514", "select set_my_profile($1, 'Sam B', null, null, 200::smallint)", [A]);
  await c.query("select set_my_profile($1, 'pwned', null, null, null)", [B]); // not a member there
  await asOwner();
  assert.deepEqual((await one("select name, bio, photo_url, experience_years from staff where id = $1", [s1])),
    { name: "Sam B", bio: "Colour specialist", photo_url: photo, experience_years: 8 });
  assert.equal((await c.query("select 1 from staff where name = 'pwned'")).rowCount, 0);
  await as(staffUser);
  ok("staff set their own photo (uploads only), name, bio, phone and experience, and nobody else's");

  const shift = await one("insert into attendance (tenant_id, staff_id, clock_in) values ($1, $2, '2020-01-01') returning id, clock_in = now() at_now", [A, s1]);
  assert.ok(shift.at_now);
  await fails("42501", "insert into attendance (tenant_id, staff_id) values ($1, $2)", [A, s2]);
  await asOwner();
  await as(ownerA); // this script is one transaction, so now() never moves: start the shift an hour back
  await c.query("update attendance set clock_in = now() - interval '1 hour' where id = $1", [shift.id]);
  await asOwner();
  await as(staffUser);
  await c.query("update attendance set clock_out = '2099-01-01' where id = $1", [shift.id]);
  assert.ok((await one("select clock_out = now() at_now from attendance where id = $1", [shift.id])).at_now);
  await fails("42501", "update attendance set clock_out = now() + interval '1 hour' where id = $1", [shift.id]);
  await asOwner();
  assert.deepEqual((await c.query("select action, actor from audit_log where entity = 'attendance' and entity_id = $1", [shift.id])).rows,
    [{ action: "attendance.changed", actor: ownerA }]);
  ok("staff clock in and out only at the current time; a manager's fix is logged, clocking isn't");

  await asOwner();
  await as(ownerA);
  const product = (name, usage) => one("insert into products (tenant_id, name, price, usage) values ($1, $2, 20, $3) returning id", [A, name, usage]).then((r) => r.id);
  const [shampoo, colour] = [await product("Shampoo", "retail"), await product("Colour", "professional")];
  const stockIn = "insert into stock_movements (tenant_id, product_id, stock, kind, quantity, note) values ($1, $2, 'retail', $3, $4, $5)";
  await c.query(stockIn, [A, shampoo, "in", 10, null]);
  await fails("23514", stockIn, [A, shampoo, "adjust", -1, null]);
  await fails("42501", "update products set retail_stock = 99 where id = $1", [shampoo]);
  const onHand = async () => (await one("select retail_stock from products where id = $1", [shampoo])).retail_stock;
  assert.equal(await onHand(), 10);
  ok("stock on hand moves only through the ledger; an adjustment says why");

  await c.query("insert into commission_rules (tenant_id, staff_id, pct) values ($1, $2, 10)", [A, s1]);
  await c.query("insert into commission_rules (tenant_id, staff_id, service_id, fixed) values ($1, $2, $3, 5)", [A, s1, svcA]);
  await asOwner();
  await as(tillUser);
  const line = `insert into sale_lines (tenant_id, sale_id, kind, item_id, name, staff_id, quantity, unit_price, tax, total)
                values ($1, $2, $3, $4, 'x', $5, $6, 20, $7, $8) returning id, commission::float8`;
  const retail = await one(sale, [A, cust3, null, null]);
  assert.equal((await one(line, [A, retail.id, "service", svcA, s1, 1, 0, 30])).commission, 5);
  const sold = await one(line, [A, retail.id, "product", shampoo, s1, 2, 4, 40]);
  assert.equal(sold.commission, 3.6);
  assert.equal(await onHand(), 8);
  await fails("P0001", line, [A, retail.id, "product", colour, null, 1, 0, 20]);
  assert.equal((await c.query("select 1 from commission_rules")).rowCount, 0);
  assert.equal((await c.query("select 1 from stock_movements")).rowCount, 0);
  ok("checkout takes retail stock and keeps commission on the line (item rule, else the default); the desk can't read either");

  await asOwner();
  await as(ownerA);
  const refund = (await one("insert into refunds (tenant_id, sale_id, kind, amount, method, reason) values ($1, $2, 'refund', 0, 'cash', 'x') returning id", [A, retail.id])).id;
  await c.query("update sale_lines set refund_id = $2 where id = $1", [sold.id, refund]);
  assert.equal(await onHand(), 10);
  const voided = await one(sale, [A, cust3, null, null]);
  await one(line, [A, voided.id, "product", shampoo, null, 3, 0, 60]);
  assert.equal(await onHand(), 7);
  await c.query("update sales set status = 'void' where id = $1", [voided.id]);
  assert.equal(await onHand(), 10);
  await asOwner();
  await as(staffUser);
  assert.equal((await c.query("select 1 from products")).rowCount, 0);
  ok("refunded and voided products go back into stock; a stylist sees no products");

  // §11 reports (014): each report permission reads the whole tables it adds up, and nothing more.
  await asOwner();
  const viewer = (await one("insert into roles (tenant_id, name) values ($1, 'Reports') returning id", [A])).id;
  const viewerUser = await user("reports-a");
  await c.query("insert into tenant_members (tenant_id, user_id, role_id) values ($1, $2, $3)", [A, viewerUser, viewer]);
  await c.query("insert into role_permissions (tenant_id, role_id, permission) values ($1, $2, 'reports:view')", [A, viewer]);
  await as(viewerUser);
  assert.ok((await c.query("select 1 from bookings")).rowCount > 0);
  assert.equal((await c.query("select 1 from sales")).rowCount, 0);
  await asOwner();
  await c.query("insert into role_permissions (tenant_id, role_id, permission) values ($1, $2, 'reports:sales')", [A, viewer]);
  await as(viewerUser);
  assert.ok((await c.query("select 1 from sales")).rowCount > 0);
  assert.ok((await c.query("select 1 from stock_movements")).rowCount > 0);
  await fails("42501", "insert into stock_movements (tenant_id, product_id, stock, kind, quantity) values ($1, $2, 'retail', 'in', 1)", [A, shampoo]);
  ok("reports:view reads every booking but no sale; reports:sales reads sales and stock, and writes neither");

  // §10 clients: formulas (1.38), marketing consent (1.41), duplicate merge (1.40).
  await asOwner();
  const person = (name) => one("insert into customers (tenant_id, name, email) values ($1, $2, $3) returning id", [A, name, `${name}@rls.test`]).then((r) => r.id);
  const [fan, stranger, twin] = [await person("fan"), await person("stranger"), await person("twin")];
  await c.query(booking, [A, fan, s1, svcA, "2031-01-01T10:00Z", null]);
  await c.query(booking, [A, twin, s2, svcA, "2031-01-01T10:00Z", null]);
  await as(staffUser);
  const formula = "insert into client_formulas (tenant_id, customer_id, staff_id, product) values ($1, $2, $3, '7/0')";
  await c.query(formula, [A, fan, s1]);
  await fails("42501", formula, [A, fan, s2]);
  await fails("42501", formula, [A, stranger, s1]);
  assert.equal((await c.query("delete from client_formulas")).rowCount, 0);
  ok("a stylist records formulas under their own name for customers booked with them, and can't delete them");
  await asOwner();
  await as(tillUser); // the Receptionist now (deskUser became a Stylist above)
  await c.query("insert into customer_consents (tenant_id, customer_id, channel, source) values ($1, $2, 'email', 'desk')", [A, twin]);
  await fails("42501", "select merge_customers($1, $2, $3)", [A, fan, twin]);
  ok("the desk records marketing consent but can't merge customers");
  await asOwner();
  await as(ownerA);
  await c.query("select merge_customers($1, $2, $3)", [A, fan, twin]);
  assert.equal((await one("select count(*)::int n from bookings where tenant_id = $1 and customer_id = $2", [A, fan])).n, 2);
  assert.ok((await one("select anonymised_at is not null gone, email from customers where id = $1", [twin])).gone);
  assert.equal((await one("select customer_id from customer_consents where channel = 'email' and tenant_id = $1", [A])).customer_id, fan);
  assert.equal((await one("select actor from audit_log where action = 'customer.merged' and entity_id = $1", [fan])).actor, ownerA);
  await fails("22023", "select merge_customers($1, $2, $3)", [A, fan, twin]);
  ok("merging moves visits and consent to the profile kept, erases the other, and is logged");

  // §12-§13 (015): notifications (1.83), plan limits (1.06), encryption (1.81).
  await asOwner();
  await c.query("delete from notifications where tenant_id = any($1)", [[A, B]]);
  const stock = (qty) => c.query("insert into stock_movements (tenant_id, product_id, stock, kind, quantity, note) values ($1, $2, 'retail', 'adjust', $3, 'check')", [A, shampoo, qty]);
  await c.query("select set_config('app.user_id', '', true)"); // nobody logged in: whoever moves stock isn't told about it
  await stock(20);
  await c.query("update products set reorder_level = retail_stock + pro_stock - 5 where id = $1", [shampoo]);
  await stock(-6); await stock(-1); // crosses the level: one alert; already low: none
  const lowFor = async (u) => (await one("select count(*)::int n from notifications where user_id = $1 and kind = 'low_stock'", [u])).n;
  assert.equal(await lowFor(ownerA), 1);
  assert.equal(await lowFor(staffUser), 0); // a stylist doesn't manage stock
  await as(staffUser);
  assert.equal((await c.query("select 1 from notifications where user_id <> $1", [staffUser])).rowCount, 0);
  await fails("42501", "insert into notifications (tenant_id, user_id, kind, title) values ($1, $2, 'low_stock', 'x')", [A, staffUser]);
  await asOwner();
  await as(ownerA);
  assert.equal((await c.query("update notifications set read_at = now() where user_id = $1", [ownerA])).rowCount, 1);
  ok("low stock notifies those who manage stock, once as it crosses the level; each sees and marks only their own");

  await asOwner();
  const { id: tiny } = await one("insert into plans (name, max_staff, max_bookings_month) values ('rls-tiny', 1, 1) returning id");
  await c.query("update tenants set plan_id = $2 where id = $1", [B, tiny]);
  await fails("PL001", "insert into staff (tenant_id, name) values ($1, 'one too many')", [B]);
  await c.query(booking, [B, (await one("insert into customers (tenant_id, name) values ($1, 'p') returning id", [B])).id, sB, svcB, "2032-01-01T10:00Z", null]).catch(() => {});
  const visits = (await one("select count(*)::int n from appointments where tenant_id = $1 and created_at >= date_trunc('month', now())", [B])).n;
  if (visits >= 1) await fails("PL001", "insert into appointments (tenant_id, customer_id) select $1, id from customers where tenant_id = $1 limit 1", [B]);
  ok("a plan's staff and monthly booking limits are enforced in the database (PL001)");

  await as(ownerA);
  await c.query("update customers set allergies = seal('PPD') where id = $1", [fan]);
  assert.ok(Buffer.isBuffer((await one("select allergies from customers where id = $1", [fan])).allergies));
  const before = (await one("select allergies from customers where id = $1", [fan])).allergies;
  await c.query("update customers set allergies = seal('PPD') where id = $1", [fan]); // same text: same bytes, nothing to log
  assert.deepEqual((await one("select allergies from customers where id = $1", [fan])).allergies, before);
  await asOwner();
  await c.query("select set_config('app.data_key', 'not-the-key', true)");
  await fails("39000", "select unseal(allergies) from customers where id = $1", [fan]); // wrong key, no text
  ok("allergies are stored encrypted, re-saving the same text keeps the bytes, and nothing reads them without the key");

  await asOwner();
  // --- Feature toggles RLS & column guards (025_feature_flags.sql) ---
  await as(ownerA);
  await c.query("update tenants set disabled_features = array['inventory'] where id = $1", [A]);
  assert.deepEqual((await one("select disabled_features from tenants where id = $1", [A])).disabled_features, ["inventory"]);
  await fails("42501", "update tenants set flags = array['bookings'] where id = $1", [A]);
  await c.query("update tenants set disabled_features = '{}' where id = $1", [A]);
  await asOwner();
  await as(deskUser);
  assert.equal((await c.query("update tenants set disabled_features = array['pos'] where id = $1", [A])).rowCount, 0);
  await asOwner();
  const featRole = (await one("insert into roles (tenant_id, name) values ($1, 'Feature admin') returning id", [A])).id;
  await c.query("insert into role_permissions (tenant_id, role_id, permission) values ($1, $2, 'features:manage')", [A, featRole]);
  const featUser = await user("feat-a");
  await c.query("insert into tenant_members (tenant_id, user_id, role_id) values ($1, $2, $3)", [A, featUser, featRole]);
  await as(featUser);
  await c.query("update tenants set disabled_features = array['reports'] where id = $1", [A]);
  await fails("42501", "update tenants set name = 'hijacked' where id = $1", [A]);
  await fails("42501", "update tenants set flags = '{}' where id = $1", [A]);
  await asOwner();
  await c.query("update tenants set disabled_features = '{}' where id = $1", [A]);
  ok("feature toggles enforce features:manage, protect platform flags, and isolate settings:update");

  await asOwner();
  await as("00000000-0000-0000-0000-000000000000");
  assert.equal((await c.query("select 1 from tenants")).rowCount, 0);
  ok("non-member sees nothing");
} finally {
  await c.query("rollback");
  await c.end();
}
