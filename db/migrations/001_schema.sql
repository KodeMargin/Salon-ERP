-- Spec §5 schema, Neon edition (see docs/aura-salon-todo.md §0-§1):
-- users live in neon_auth."user", platform admins are neon_auth."user".role = 'admin',
-- child rows reference parents through (tenant_id, id) so they can never cross tenants.
create extension if not exists btree_gist;
create extension if not exists pgcrypto;

-- ============ PLATFORM ============
create table tenants (
  id                 uuid primary key default gen_random_uuid(),
  slug               text unique not null check (
    slug ~ '^[a-z0-9-]{3,40}$'
    -- static routes win over /[slug], so these would be unreachable booking pages
    and slug not in ('app','admin','login','invite','api','privacy','terms','reset-password',
                     '_next','favicon.ico','robots.txt','sitemap.xml')
  ),
  name               text not null,
  logo_url           text,
  brand_color        text default '#111827',
  phone              text check (phone ~ '^\+[1-9][0-9]{6,14}$'),
  email              text,
  address            text,
  instagram          text,
  about              text,
  timezone           text not null default 'America/New_York',
  currency           char(3) not null default 'USD',
  slot_interval_min  int  not null default 15,
  min_notice_min     int  not null default 120,
  max_advance_days   int  not null default 60,
  buffer_min         int  not null default 0,
  subscription_status text not null default 'trial'
    check (subscription_status in ('trial','active','paused','cancelled')),
  created_at         timestamptz not null default now()
);

-- ============ SETTINGS ============
create table business_hours (
  id        uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  weekday   smallint not null check (weekday between 0 and 6), -- 0 = Sunday
  open_time  time not null,
  close_time time not null,
  check (close_time > open_time)
);

create table closures (
  id        uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  date      date not null,
  reason    text
);

-- ============ SERVICES ============
create table services (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references tenants(id) on delete cascade,
  name         text not null,
  category     text,
  description  text,
  duration_min int  not null check (duration_min > 0),
  price        numeric(10,2) not null default 0,
  price_from   boolean not null default false,
  sort_order   int not null default 0,
  is_active    boolean not null default true,
  unique (tenant_id, id)
);

-- ============ STAFF ============
create table staff (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references tenants(id) on delete cascade,
  name       text not null,
  photo_url  text,
  bio        text,
  email      text,
  is_active  boolean not null default true,
  sort_order int not null default 0,
  unique (tenant_id, id)
);

-- ============ MEMBERSHIP ============
create table tenant_members (
  tenant_id uuid references tenants(id) on delete cascade,
  user_id   uuid references neon_auth."user"(id) on delete cascade,
  role      text not null check (role in ('owner','staff')),
  staff_id  uuid,               -- set when role = staff
  primary key (tenant_id, user_id),
  foreign key (tenant_id, staff_id) references staff(tenant_id, id) on delete set null (staff_id)
);

create table invites (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants(id) on delete cascade,
  email       text not null,
  role        text not null default 'staff' check (role in ('owner','staff')),
  staff_id    uuid,
  token_hash  text unique not null,  -- sha256 of the token in the invite link
  expires_at  timestamptz not null,
  used_at     timestamptz,
  created_at  timestamptz not null default now(),
  foreign key (tenant_id, staff_id) references staff(tenant_id, id) on delete cascade
);

create table staff_services (
  tenant_id  uuid not null references tenants(id) on delete cascade,
  staff_id   uuid not null,
  service_id uuid not null,
  primary key (staff_id, service_id),
  foreign key (tenant_id, staff_id)   references staff(tenant_id, id)    on delete cascade,
  foreign key (tenant_id, service_id) references services(tenant_id, id) on delete cascade
);

create table staff_hours (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references tenants(id) on delete cascade,
  staff_id   uuid not null,
  weekday    smallint not null check (weekday between 0 and 6),
  start_time time not null,
  end_time   time not null,
  check (end_time > start_time),
  foreign key (tenant_id, staff_id) references staff(tenant_id, id) on delete cascade
);

create table staff_time_off (
  id        uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  staff_id  uuid not null,
  start_at  timestamptz not null,
  end_at    timestamptz not null,
  reason    text,
  check (end_at > start_at),
  foreign key (tenant_id, staff_id) references staff(tenant_id, id) on delete cascade
);

-- ============ CUSTOMERS ============
create table customers (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants(id) on delete cascade,
  name        text not null,
  email       text,
  phone       text check (phone ~ '^\+[1-9][0-9]{6,14}$'),  -- E.164 only
  notes       text,
  created_at  timestamptz not null default now(),
  anonymised_at timestamptz,
  unique (tenant_id, id)
);
create unique index customers_tenant_email on customers(tenant_id, lower(email)) where email is not null;
create unique index customers_tenant_phone on customers(tenant_id, phone) where phone is not null;

-- ============ BOOKINGS ============
create table bookings (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references tenants(id) on delete cascade,
  customer_id    uuid not null,
  staff_id       uuid not null,
  service_id     uuid not null,
  start_at       timestamptz not null,
  end_at         timestamptz not null,
  status         text not null default 'confirmed'
    check (status in ('confirmed','completed','no_show','cancelled')),
  price          numeric(10,2) not null,       -- snapshot at booking time
  source         text not null default 'online' check (source in ('online','manual')),
  customer_note  text,
  internal_note  text,
  manage_token_hash text,                      -- sha256 of token in email link
  reminder_sent_at  timestamptz,
  cancelled_at      timestamptz,
  created_at        timestamptz not null default now(),
  check (end_at > start_at),
  foreign key (tenant_id, customer_id) references customers(tenant_id, id),
  foreign key (tenant_id, staff_id)    references staff(tenant_id, id),
  foreign key (tenant_id, service_id)  references services(tenant_id, id),

  -- THE double-booking guard
  constraint no_overlap exclude using gist (
    staff_id with =,
    tstzrange(start_at, end_at, '[)') with &&
  ) where (status in ('confirmed','completed'))
);

create index bookings_tenant_start on bookings(tenant_id, start_at);
create index bookings_staff_start  on bookings(staff_id, start_at);
create index bookings_reminder     on bookings(start_at) where reminder_sent_at is null and status = 'confirmed';
