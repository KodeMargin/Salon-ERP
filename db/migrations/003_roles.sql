-- Roles & permissions. Each salon has its own roles; a role is a named list of permissions.
-- The Owner role (is_owner) has every permission and can't be edited. Every member has exactly one role.
-- The permission list must match src/lib/auth/permissions.ts (permissions.test.mjs checks it).
create table roles (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants(id) on delete cascade,
  name        text not null check (length(name) between 1 and 50),
  is_owner    boolean not null default false,
  permissions text[] not null default '{}' check (permissions <@ array[
    'bookings.all', 'customers.manage', 'customers.export', 'services.manage',
    'staff.manage', 'settings.manage', 'team.manage'
  ]::text[]),
  unique (tenant_id, id),
  unique (tenant_id, name)
);
create unique index roles_one_owner on roles(tenant_id) where is_owner;

create function seed_roles(t uuid) returns void language sql as $$
  insert into roles (tenant_id, name, is_owner, permissions) values
    (t, 'Owner', true, '{}'),
    (t, 'Manager', false, array['bookings.all','customers.manage','customers.export','services.manage','staff.manage']),
    (t, 'Receptionist', false, array['bookings.all','customers.manage']),
    (t, 'Stylist', false, '{}')
$$;
create function tenants_seed_roles() returns trigger language plpgsql as $$
begin
  perform seed_roles(new.id);
  return null;
end $$;
-- Every way of creating a salon (admin page, create-tenant script, tests) gets the default roles.
create trigger tenants_seed_roles after insert on tenants for each row execute function tenants_seed_roles();
select seed_roles(id) from tenants;

-- ---- old owner/staff policies go before their helper and the role columns ----
do $$
declare t text;
begin
  foreach t in array array['tenant_members','business_hours','closures','services','staff',
                           'staff_services','staff_hours','staff_time_off','customers'] loop
    execute format('drop policy %I on %I', t || '_read', t);
    execute format('drop policy %I on %I', t || '_write', t);
  end loop;
end $$;
drop policy invites_write on invites;
drop policy tenants_read on tenants;
drop policy tenants_update on tenants;
drop policy bookings_owner on bookings;
drop policy bookings_staff_read on bookings;
drop policy bookings_staff_update on bookings;
drop function is_owner(uuid);

-- ---- members and invites point at a role: owner → Owner, staff → Stylist ----
alter table tenant_members add column role_id uuid;
update tenant_members m set role_id = r.id from roles r
 where r.tenant_id = m.tenant_id and r.name = case m.role when 'owner' then 'Owner' else 'Stylist' end;
alter table tenant_members alter column role_id set not null, drop column role,
  add foreign key (tenant_id, role_id) references roles(tenant_id, id); -- a role in use can't be deleted

alter table invites add column role_id uuid;
update invites i set role_id = r.id from roles r
 where r.tenant_id = i.tenant_id and r.name = case i.role when 'owner' then 'Owner' else 'Stylist' end;
alter table invites alter column role_id set not null, drop column role,
  add foreign key (tenant_id, role_id) references roles(tenant_id, id) on delete cascade;

grant select, insert, update, delete on roles to app_user;

-- ---- helpers (security definer: read membership as the owner, so policies don't recurse) ----
create function has_perm(t uuid, p text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from tenant_members m join roles r on r.tenant_id = m.tenant_id and r.id = m.role_id
                 where m.tenant_id = t and m.user_id = current_app_user() and (r.is_owner or p = any(r.permissions)))
$$;

create function am_owner(t uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from tenant_members m join roles r on r.tenant_id = m.tenant_id and r.id = m.role_id
                 where m.tenant_id = t and m.user_id = current_app_user() and r.is_owner)
$$;

create function is_owner_role(r uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_owner from roles where id = r), false)
$$;

-- Names and emails of a salon's members, for the Team page. app_user has no access to neon_auth, and only members get rows.
create function member_profiles(t uuid) returns table (user_id uuid, name text, email text)
language sql stable security definer set search_path = public as $$
  select u.id, u.name, u.email from tenant_members m join neon_auth."user" u on u.id = m.user_id
   where m.tenant_id = t and is_member(t)
$$;

-- ---- policies: every member reads the salon's setup; each area is written with its permission ----
create policy tenants_read   on tenants for select using (is_member(id));
create policy tenants_update on tenants for update using (has_perm(id, 'settings.manage')) with check (has_perm(id, 'settings.manage'));

do $$
declare t text; p text;
begin
  for t, p in select * from (values ('business_hours','settings.manage'), ('closures','settings.manage'),
                     ('services','services.manage'), ('staff','staff.manage'), ('staff_services','staff.manage'),
                     ('staff_hours','staff.manage'), ('staff_time_off','staff.manage'), ('roles','team.manage')) v loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy %I on %I for select using (is_member(tenant_id))', t || '_read', t);
    execute format('create policy %I on %I for all using (has_perm(tenant_id, %L)) with check (has_perm(tenant_id, %L))',
                   t || '_write', t, p, p);
  end loop;
end $$;
-- Nobody edits or deletes the Owner role through the app.
alter policy roles_write on roles using (has_perm(tenant_id, 'team.manage') and not is_owner)
  with check (has_perm(tenant_id, 'team.manage') and not is_owner);

-- Team: only owners give, change or take away the Owner role. Invites hold token hashes: team managers only.
create policy tenant_members_read on tenant_members for select using (is_member(tenant_id));
create policy tenant_members_write on tenant_members for all
  using (has_perm(tenant_id, 'team.manage') and (am_owner(tenant_id) or not is_owner_role(role_id)))
  with check (has_perm(tenant_id, 'team.manage') and (am_owner(tenant_id) or not is_owner_role(role_id)));
create policy invites_write on invites for all
  using (has_perm(tenant_id, 'team.manage') and (am_owner(tenant_id) or not is_owner_role(role_id)))
  with check (has_perm(tenant_id, 'team.manage') and (am_owner(tenant_id) or not is_owner_role(role_id)));

-- Bookings: "bookings.all" sees and manages every booking; everyone else sees and updates their own.
create policy bookings_read on bookings for select
  using (has_perm(tenant_id, 'bookings.all') or staff_id = my_staff_id(tenant_id));
create policy bookings_insert on bookings for insert with check (has_perm(tenant_id, 'bookings.all'));
create policy bookings_delete on bookings for delete using (has_perm(tenant_id, 'bookings.all'));
-- customers.manage: erasing a customer clears the notes on their bookings.
-- ponytail: a member may update any column of their own bookings; the app only sends status.
create policy bookings_update on bookings for update
  using (has_perm(tenant_id, 'bookings.all') or has_perm(tenant_id, 'customers.manage') or staff_id = my_staff_id(tenant_id))
  with check (has_perm(tenant_id, 'bookings.all') or has_perm(tenant_id, 'customers.manage') or staff_id = my_staff_id(tenant_id));

-- Customers: with bookings or customer access, all of them; otherwise only people booked with you.
create policy customers_read on customers for select using (
  has_perm(tenant_id, 'bookings.all') or has_perm(tenant_id, 'customers.manage')
  or exists (select 1 from bookings b where b.tenant_id = customers.tenant_id and b.customer_id = customers.id
                                        and b.staff_id = my_staff_id(customers.tenant_id)));
create policy customers_write on customers for all
  using (has_perm(tenant_id, 'bookings.all') or has_perm(tenant_id, 'customers.manage'))
  with check (has_perm(tenant_id, 'bookings.all') or has_perm(tenant_id, 'customers.manage'));
