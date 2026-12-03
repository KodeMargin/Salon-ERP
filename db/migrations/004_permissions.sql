-- Granular resource:action permissions (the AMS model): a global permission catalog, a role ↔ permission
-- join table with who granted what, and an append-only audit of every grant and revoke.
-- Replaces 003's coarse roles.permissions array. Catalog in code: src/lib/auth/permissions.ts.

-- ============ CATALOG ============
create table permissions (name text primary key check (name ~ '^[a-z-]+:[a-z-]+$'));
insert into permissions (name) values
  ('bookings:view'), ('bookings:create'), ('bookings:update'), ('bookings:cancel'),
  ('my-bookings:view'), ('my-bookings:update'),
  ('customers:view'), ('customers:update'), ('customers:delete'), ('customers:export'),
  ('services:view'), ('services:manage'),
  ('staff:view'), ('staff:manage'),
  ('settings:view'), ('settings:update'),
  ('reports:view'),
  ('members:view'), ('members:invite'), ('members:update'), ('members:remove'),
  ('roles:view'), ('roles:manage');

-- Built-in roles: can't be renamed or deleted, their permissions can be edited (AMS IsSystem).
alter table roles add column is_system boolean not null default false;
update roles set is_system = true where name in ('Owner', 'Manager', 'Receptionist', 'Stylist');

create table role_permissions (
  tenant_id  uuid not null references tenants(id) on delete cascade,
  role_id    uuid not null,
  permission text not null references permissions(name),
  granted_at timestamptz not null default now(),
  granted_by uuid default current_app_user(), -- null = system (seeding, migrations)
  primary key (role_id, permission),
  foreign key (tenant_id, role_id) references roles(tenant_id, id) on delete cascade
);

-- One row per actual change. Names are snapshots so the history survives a role's deletion.
create table role_permission_audit (
  id          bigint generated always as identity primary key,
  tenant_id   uuid not null references tenants(id) on delete cascade,
  role_id     uuid not null,
  role_name   text not null,
  permission  text not null,
  action      text not null check (action in ('granted', 'revoked')),
  actor       uuid, -- null = system
  occurred_at timestamptz not null default now()
);
create index role_permission_audit_role on role_permission_audit(role_id, occurred_at desc);

-- security definer: app_user writes the audit only through this trigger, never directly.
create function audit_role_permission() returns trigger
language plpgsql security definer set search_path = public as $$
declare r role_permissions := coalesce(new, old);
begin
  insert into role_permission_audit (tenant_id, role_id, role_name, permission, action, actor)
  select r.tenant_id, r.role_id, coalesce((select name from roles where id = r.role_id), '(deleted role)'), r.permission,
         case tg_op when 'INSERT' then 'granted' else 'revoked' end, current_app_user()
   where exists (select 1 from tenants where id = r.tenant_id); -- not while the whole salon is being deleted
  return null;
end $$;
create trigger role_permissions_audit after insert or delete on role_permissions
  for each row execute function audit_role_permission();

-- ============ 003's coarse permissions → the new ones ============
insert into role_permissions (tenant_id, role_id, permission)
select r.tenant_id, r.id, p
  from roles r, unnest(r.permissions || '{_everyone}'::text[]) old,
       unnest(case old
         when 'bookings.all'     then array['bookings:view','bookings:create','bookings:update','bookings:cancel']
         when 'customers.manage' then array['customers:view','customers:update','customers:delete']
         when 'customers.export' then array['customers:view','customers:export']
         when 'services.manage'  then array['services:view','services:manage']
         when 'staff.manage'     then array['staff:view','staff:manage']
         when 'settings.manage'  then array['settings:view','settings:update']
         when 'team.manage'      then array['members:view','members:invite','members:update','members:remove','roles:view','roles:manage']
         when '_everyone'        then array['my-bookings:view','my-bookings:update'] -- was implicit for every member
       end) p
 where not r.is_owner
on conflict do nothing;
-- The seeded Manager also gets reports and read access to settings and the team (see seed_roles below).
insert into role_permissions (tenant_id, role_id, permission)
select tenant_id, id, unnest(array['reports:view','settings:view','members:view','roles:view']) from roles where name = 'Manager' and is_system
on conflict do nothing;
truncate role_permission_audit; -- the backfill isn't anyone's change

-- ============ default roles for new salons ============
-- Why each role holds what it holds (AMS DefaultInstituteRolePermissions):
--   Manager      runs the floor: all bookings, customers (no erasure), services, staff, reports;
--                sees settings and the team but changes neither.
--   Receptionist runs the desk: every booking and the customers behind them; sees services and staff
--                to book with. No reports (salon revenue), no export, no erasure.
--   Stylist      their own column: their bookings, marked completed / no-show.
create or replace function seed_roles(t uuid) returns void language sql as $$
  with r as (
    insert into roles (tenant_id, name, is_owner, is_system) values
      (t, 'Owner', true, true), (t, 'Manager', false, true), (t, 'Receptionist', false, true), (t, 'Stylist', false, true)
    returning id, name)
  insert into role_permissions (tenant_id, role_id, permission)
  select t, r.id, p from r, unnest(case r.name
    when 'Manager' then array['bookings:view','bookings:create','bookings:update','bookings:cancel','my-bookings:view','my-bookings:update',
                              'customers:view','customers:update','customers:export','services:view','services:manage',
                              'staff:view','staff:manage','settings:view','reports:view','members:view','roles:view']
    when 'Receptionist' then array['bookings:view','bookings:create','bookings:update','bookings:cancel','my-bookings:view','my-bookings:update',
                                   'customers:view','customers:update','services:view','staff:view']
    when 'Stylist' then array['my-bookings:view','my-bookings:update']
    else '{}'::text[] end) p
$$;

-- ============ policies, rewritten for the new names ============
drop policy tenants_update on tenants;
drop policy bookings_read on bookings;
drop policy bookings_insert on bookings;
drop policy bookings_delete on bookings;
drop policy bookings_update on bookings;
drop policy customers_read on customers;
drop policy customers_write on customers;
drop policy tenant_members_write on tenant_members;
drop policy invites_write on invites;
do $$
declare t text;
begin
  foreach t in array array['business_hours','closures','services','staff','staff_services','staff_hours','staff_time_off','roles'] loop
    execute format('drop policy %I on %I', t || '_write', t);
  end loop;
end $$;

alter table roles drop column permissions;
create or replace function has_perm(t uuid, p text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from tenant_members m join roles r on r.tenant_id = m.tenant_id and r.id = m.role_id
                 where m.tenant_id = t and m.user_id = current_app_user()
                   and (r.is_owner or exists (select 1 from role_permissions rp where rp.role_id = r.id and rp.permission = p)))
$$;

grant select on permissions to app_user;
grant select, insert, delete on role_permissions to app_user;
grant select on role_permission_audit to app_user;
alter table role_permissions enable row level security;
alter table role_permission_audit enable row level security;

create policy tenants_update on tenants for update using (has_perm(id, 'settings:update')) with check (has_perm(id, 'settings:update'));

do $$
declare t text; p text;
begin
  for t, p in select * from (values ('business_hours','settings:update'), ('closures','settings:update'),
                     ('services','services:manage'), ('staff','staff:manage'), ('staff_services','staff:manage'),
                     ('staff_hours','staff:manage'), ('staff_time_off','staff:manage')) v loop
    execute format('create policy %I on %I for all using (has_perm(tenant_id, %L)) with check (has_perm(tenant_id, %L))',
                   t || '_write', t, p, p);
  end loop;
end $$;

-- Roles: nobody edits the Owner role; built-in roles can't be deleted (renaming them is refused by the app).
create policy roles_insert on roles for insert with check (has_perm(tenant_id, 'roles:manage') and not is_owner and not is_system);
create policy roles_update on roles for update using (has_perm(tenant_id, 'roles:manage') and not is_owner)
  with check (has_perm(tenant_id, 'roles:manage') and not is_owner);
create policy roles_delete on roles for delete using (has_perm(tenant_id, 'roles:manage') and not is_owner and not is_system);
create policy role_permissions_read on role_permissions for select using (is_member(tenant_id));
create policy role_permissions_write on role_permissions for all
  using (has_perm(tenant_id, 'roles:manage') and not is_owner_role(role_id))
  with check (has_perm(tenant_id, 'roles:manage') and not is_owner_role(role_id));
create policy role_permission_audit_read on role_permission_audit for select using (has_perm(tenant_id, 'roles:view'));

-- Team: only owners give, change or take away the Owner role. Joining happens through the invite token (owner role).
create policy tenant_members_update on tenant_members for update
  using (has_perm(tenant_id, 'members:update') and (am_owner(tenant_id) or not is_owner_role(role_id)))
  with check (has_perm(tenant_id, 'members:update') and (am_owner(tenant_id) or not is_owner_role(role_id)));
create policy tenant_members_delete on tenant_members for delete
  using (has_perm(tenant_id, 'members:remove') and (am_owner(tenant_id) or not is_owner_role(role_id)));
create policy invites_write on invites for all
  using (has_perm(tenant_id, 'members:invite') and (am_owner(tenant_id) or not is_owner_role(role_id)))
  with check (has_perm(tenant_id, 'members:invite') and (am_owner(tenant_id) or not is_owner_role(role_id)));

-- Bookings: bookings:view sees all; my-bookings:view sees the ones on your staff profile. No delete path.
create policy bookings_read on bookings for select using (
  has_perm(tenant_id, 'bookings:view') or (has_perm(tenant_id, 'my-bookings:view') and staff_id = my_staff_id(tenant_id)));
create policy bookings_insert on bookings for insert with check (has_perm(tenant_id, 'bookings:create'));
-- Which columns each permission may change (cancel vs status vs time) is the app's: src/app/app/bookings/actions.ts.
-- customers:delete clears an erased customer's booking notes.
create policy bookings_update on bookings for update
  using (has_perm(tenant_id, 'bookings:update') or has_perm(tenant_id, 'bookings:cancel') or has_perm(tenant_id, 'customers:delete')
         or (has_perm(tenant_id, 'my-bookings:update') and staff_id = my_staff_id(tenant_id)))
  with check (has_perm(tenant_id, 'bookings:update') or has_perm(tenant_id, 'bookings:cancel') or has_perm(tenant_id, 'customers:delete')
         or (has_perm(tenant_id, 'my-bookings:update') and staff_id = my_staff_id(tenant_id)));

-- Customers: everyone who books or manages them; otherwise only people booked with you. Creating one is part of booking.
create policy customers_read on customers for select using (
  has_perm(tenant_id, 'customers:view') or has_perm(tenant_id, 'bookings:view') or has_perm(tenant_id, 'bookings:create')
  or (has_perm(tenant_id, 'my-bookings:view') and exists (
        select 1 from bookings b where b.tenant_id = customers.tenant_id and b.customer_id = customers.id
                                   and b.staff_id = my_staff_id(customers.tenant_id))));
create policy customers_insert on customers for insert with check (has_perm(tenant_id, 'bookings:create'));
create policy customers_update on customers for update
  using (has_perm(tenant_id, 'customers:update') or has_perm(tenant_id, 'customers:delete'))
  with check (has_perm(tenant_id, 'customers:update') or has_perm(tenant_id, 'customers:delete'));
