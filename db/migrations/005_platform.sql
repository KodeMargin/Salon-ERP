-- Platform-owner tooling for /admin: platform settings, salon billing, a payment ledger, editable
-- default roles for new salons, and an audit log of what platform admins do.
-- None of these tables is granted to app_user (002_rls.sql grants per table), so salon logins can't
-- read them; /admin reads and writes them through `pool`.

-- ============ PLATFORM SETTINGS (one row) ============
create table platform_settings (
  id                  boolean primary key default true check (id),
  platform_name       text not null default 'Aura',
  support_email       text,
  billing_currency    text not null default 'USD',
  default_monthly_fee numeric(10,2) not null default 0 check (default_monthly_fee >= 0),
  default_setup_fee   numeric(10,2) not null default 0 check (default_setup_fee >= 0),
  trial_days          int not null default 14 check (trial_days between 0 and 365),
  default_timezone    text not null default 'America/New_York',
  default_currency    text not null default 'USD',
  updated_at          timestamptz not null default now()
);
insert into platform_settings default values;

-- ============ SALON BILLING ============
-- Billing is manual in v1 (spec 3.11): the platform records payments it receives and extends paid_until.
alter table tenants
  add column monthly_fee   numeric(10,2) not null default 0 check (monthly_fee >= 0),
  add column setup_fee     numeric(10,2) not null default 0 check (setup_fee >= 0),
  add column trial_ends_on date,
  add column paid_until    date;
update tenants set trial_ends_on = created_at::date + 14 where subscription_status = 'trial';

create table platform_payments (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants(id) on delete cascade,
  kind        text not null check (kind in ('setup', 'subscription', 'other')),
  amount      numeric(10,2) not null check (amount > 0),
  months      int not null default 0 check (months between 0 and 36), -- subscription months this pays for
  paid_on     date not null,
  method      text not null check (method in ('bank', 'card', 'cash', 'other')),
  reference   text check (length(reference) <= 100),
  note        text check (length(note) <= 500),
  recorded_by uuid references neon_auth."user"(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index platform_payments_tenant on platform_payments (tenant_id, paid_on desc);
create index platform_payments_paid_on on platform_payments (paid_on);

-- ============ DEFAULT ROLES FOR NEW SALONS ============
-- What seed_roles() grants Manager / Receptionist / Stylist. Editing it changes new salons only.
create table role_templates (
  role_name  text not null check (role_name in ('Manager', 'Receptionist', 'Stylist')),
  permission text not null references permissions(name),
  primary key (role_name, permission)
);
insert into role_templates (role_name, permission)
select 'Manager', unnest(array['bookings:view','bookings:create','bookings:update','bookings:cancel','my-bookings:view','my-bookings:update',
                               'customers:view','customers:update','customers:export','services:view','services:manage',
                               'staff:view','staff:manage','settings:view','reports:view','members:view','roles:view'])
union all
select 'Receptionist', unnest(array['bookings:view','bookings:create','bookings:update','bookings:cancel','my-bookings:view','my-bookings:update',
                                    'customers:view','customers:update','services:view','staff:view'])
union all
select 'Stylist', unnest(array['my-bookings:view','my-bookings:update']);

create or replace function seed_roles(t uuid) returns void language sql as $$
  with r as (
    insert into roles (tenant_id, name, is_owner, is_system) values
      (t, 'Owner', true, true), (t, 'Manager', false, true), (t, 'Receptionist', false, true), (t, 'Stylist', false, true)
    returning id, name)
  insert into role_permissions (tenant_id, role_id, permission)
  select t, r.id, rt.permission from r join role_templates rt on rt.role_name = r.name
$$;

-- ============ ADMIN AUDIT ============
-- Append-only. Emails and salon names are snapshots so entries outlive the user or salon.
create table admin_audit (
  id             bigint generated always as identity primary key,
  actor_id       uuid,
  actor_email    text not null,
  action         text not null,
  tenant_id      uuid references tenants(id) on delete set null,
  tenant_name    text,
  target_user_id uuid,
  target_email   text,
  detail         text,
  occurred_at    timestamptz not null default now()
);
create index admin_audit_occurred on admin_audit (occurred_at desc);
