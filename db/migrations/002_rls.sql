-- RLS for /app queries. The owner role bypasses RLS, so src/lib/db.ts withUser() switches to
-- app_user and sets app.user_id for the transaction. Public pages and cron stay on the owner role
-- and must always filter by tenant_id.
-- Grants are explicit per table (no default privileges): a new table is "permission denied" for
-- app_user until a migration grants it and adds policies, so a forgotten policy fails closed.
create role app_user nologin;
grant app_user to current_user;
grant usage on schema public to app_user;
grant select, insert, update, delete on
  tenants, tenant_members, invites, business_hours, closures, services, staff,
  staff_services, staff_hours, staff_time_off, customers, bookings
to app_user;

-- nullif: once set in a session, the setting reverts to '' (not null) after the transaction.
create function current_app_user() returns uuid
language sql stable as $$ select nullif(current_setting('app.user_id', true), '')::uuid $$;

-- security definer: reads tenant_members as the owner, so tenant_members' own policies don't recurse.
create function is_member(t uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from tenant_members where tenant_id = t and user_id = current_app_user())
$$;

create function is_owner(t uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from tenant_members
                 where tenant_id = t and user_id = current_app_user() and role = 'owner')
$$;

create function my_staff_id(t uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select staff_id from tenant_members where tenant_id = t and user_id = current_app_user()
$$;

-- tenants: members read, owners edit. Create/delete only through the admin path (owner role).
alter table tenants enable row level security;
create policy tenants_read   on tenants for select using (is_member(id));
create policy tenants_update on tenants for update using (is_owner(id)) with check (is_owner(id));

-- Everything else: members read, owners write.
do $$
declare t text;
begin
  foreach t in array array['tenant_members','invites','business_hours','closures','services','staff',
                           'staff_services','staff_hours','staff_time_off','customers'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy %I on %I for select using (is_member(tenant_id))', t || '_read', t);
    execute format('create policy %I on %I for all using (is_owner(tenant_id)) with check (is_owner(tenant_id))',
                   t || '_write', t);
  end loop;
end $$;

-- invites hold token hashes: owners only, not every member.
drop policy invites_read on invites;

-- bookings: owners everything, staff read and update their own.
alter table bookings enable row level security;
create policy bookings_owner on bookings for all
  using (is_owner(tenant_id)) with check (is_owner(tenant_id));
create policy bookings_staff_read on bookings for select
  using (staff_id = my_staff_id(tenant_id));
-- ponytail: staff may update any column of their own bookings; the app only sends status.
-- Lock it to status with a trigger if staff ever get a raw-SQL path.
create policy bookings_staff_update on bookings for update
  using (staff_id = my_staff_id(tenant_id)) with check (staff_id = my_staff_id(tenant_id));
