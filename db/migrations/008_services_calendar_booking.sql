-- Phase 1 §3 services, §4 calendar and appointments, §5 online booking (docs/phase-1-todo.md).

-- ============ 1.13 CATEGORIES ============
create table service_categories (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references tenants(id) on delete cascade,
  name       text not null check (length(name) between 1 and 50),
  sort_order int not null default 0,
  unique (tenant_id, id),
  unique (tenant_id, name)
);
-- The old free-text values, alphabetically: the order the pages showed until now.
insert into service_categories (tenant_id, name, sort_order)
select tenant_id, name, (row_number() over (partition by tenant_id order by name) - 1)::int
  from (select distinct tenant_id, trim(category) name from services where trim(coalesce(category, '')) <> '') s;
alter table services add column category_id uuid,
  add foreign key (tenant_id, category_id) references service_categories(tenant_id, id) on delete set null (category_id);
update services v set category_id = c.id from service_categories c where c.tenant_id = v.tenant_id and c.name = trim(v.category);
alter table services drop column category;

-- ============ 1.14 BUFFER PER SERVICE ============
-- Clean-up time around this service. null = the salon's buffer_min.
alter table services add column buffer_min int check (buffer_min between 0 and 240);

-- ============ 1.15 PRICE BY STYLIST LEVEL ============
insert into permissions (name) values ('prices:update');
-- Whoever could edit services could edit prices; they keep that. Not anyone's change, so not in the audit.
insert into role_permissions (tenant_id, role_id, permission)
select tenant_id, role_id, 'prices:update' from role_permissions where permission = 'services:manage' on conflict do nothing;
delete from role_permission_audit where permission = 'prices:update';
insert into role_templates (role_name, permission) select role_name, 'prices:update' from role_templates where permission = 'services:manage';

create table staff_levels (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references tenants(id) on delete cascade,
  name       text not null check (length(name) between 1 and 50),
  sort_order int not null default 0,
  unique (tenant_id, id),
  unique (tenant_id, name)
);
alter table staff add column level_id uuid,
  add foreign key (tenant_id, level_id) references staff_levels(tenant_id, id) on delete set null (level_id);

-- A level's price (and optionally duration) for a service; staff without a level, or a level without a row, use the service's.
create table service_level_prices (
  tenant_id    uuid not null references tenants(id) on delete cascade,
  service_id   uuid not null,
  level_id     uuid not null,
  price        numeric(10,2) not null check (price >= 0),
  duration_min int check (duration_min between 5 and 720), -- null = the service's duration
  primary key (service_id, level_id),
  foreign key (tenant_id, service_id) references services(tenant_id, id) on delete cascade,
  foreign key (tenant_id, level_id) references staff_levels(tenant_id, id) on delete cascade
);

-- ============ 1.16 ADD-ONS ============
-- An add-on is booked as an extra line straight after its main service, with the same staff member.
alter table services add column is_addon boolean not null default false;
create table service_addons (
  tenant_id  uuid not null references tenants(id) on delete cascade,
  service_id uuid not null,
  addon_id   uuid not null,
  primary key (service_id, addon_id),
  check (service_id <> addon_id),
  foreign key (tenant_id, service_id) references services(tenant_id, id) on delete cascade,
  foreign key (tenant_id, addon_id) references services(tenant_id, id) on delete cascade
);

-- ============ 1.17 BUNDLES ============
create table bundles (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants(id) on delete cascade,
  name        text not null check (length(name) between 1 and 100),
  description text check (length(description) <= 1000),
  price       numeric(10,2) not null check (price >= 0), -- split across the lines in proportion to their prices
  is_active   boolean not null default true,
  sort_order  int not null default 0,
  unique (tenant_id, id)
);
create table bundle_services (
  tenant_id  uuid not null references tenants(id) on delete cascade,
  bundle_id  uuid not null,
  position   smallint not null,
  service_id uuid not null,
  primary key (bundle_id, position),
  foreign key (tenant_id, bundle_id) references bundles(tenant_id, id) on delete cascade,
  foreign key (tenant_id, service_id) references services(tenant_id, id) on delete cascade
);

-- Prices are written with prices:update, everything else about a service or bundle with services:manage.
-- A new one starts at 0 without prices:update. No login (scripts, the platform) isn't checked.
create function price_guard() returns trigger language plpgsql as $$
begin
  if current_app_user() is null or has_perm(new.tenant_id, 'prices:update') then return new; end if;
  if tg_op = 'INSERT' then
    if new.price <> 0 then raise exception 'prices:update is needed to set a price' using errcode = '42501'; end if;
  elsif to_jsonb(old) -> 'price' is distinct from to_jsonb(new) -> 'price'
     or to_jsonb(old) -> 'price_from' is distinct from to_jsonb(new) -> 'price_from' then
    raise exception 'prices:update is needed to change a price' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger services_price_guard before insert or update on services for each row execute function price_guard();
create trigger bundles_price_guard before insert or update on bundles for each row execute function price_guard();

-- ============ 1.18 RESOURCES ============
create table resources (
  id        uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  name      text not null check (length(name) between 1 and 100),
  kind      text not null default 'room' check (kind in ('room','equipment')),
  quantity  smallint not null default 1 check (quantity between 1 and 50),
  unique (tenant_id, id)
);
create table service_resources (
  tenant_id   uuid not null references tenants(id) on delete cascade,
  service_id  uuid not null,
  resource_id uuid not null,
  primary key (service_id, resource_id),
  foreign key (tenant_id, service_id) references services(tenant_id, id) on delete cascade,
  foreign key (tenant_id, resource_id) references resources(tenant_id, id) on delete cascade
);
-- Which unit (room 1, room 2…) each live booking holds. The exclusion rule is the resource twin of no_overlap.
-- Written only by the trigger below; cancelled and no-show lines hold nothing.
create table booking_resources (
  tenant_id   uuid not null references tenants(id) on delete cascade,
  booking_id  uuid not null references bookings(id) on delete cascade,
  resource_id uuid not null,
  unit        smallint not null,
  start_at    timestamptz not null,
  end_at      timestamptz not null,
  primary key (booking_id, resource_id),
  foreign key (tenant_id, resource_id) references resources(tenant_id, id) on delete cascade,
  constraint resource_no_overlap exclude using gist (
    resource_id with =, unit with =, tstzrange(start_at, end_at, '[)') with &&)
);
create index booking_resources_range on booking_resources(tenant_id, start_at);

-- Takes the first free unit of each resource the service needs. None free = 23P01, the same error as a staff clash,
-- so every booking path already reports it as "slot taken" and tries its next candidate.
create function sync_booking_resources() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record; u int;
begin
  delete from booking_resources where booking_id = new.id;
  if new.status in ('cancelled','no_show') then return null; end if;
  for r in select x.id, x.quantity from service_resources sr join resources x on x.id = sr.resource_id
            where sr.service_id = new.service_id loop
    u := 0;
    loop
      begin
        insert into booking_resources (tenant_id, booking_id, resource_id, unit, start_at, end_at)
        values (new.tenant_id, new.id, r.id, u, new.start_at, new.end_at);
        exit;
      exception when exclusion_violation then
        u := u + 1;
        if u >= r.quantity then raise exception 'resource % is fully booked', r.id using errcode = '23P01'; end if;
      end;
    end loop;
  end loop;
  return null;
end $$;
create trigger bookings_resources after insert or update of start_at, end_at, status, service_id on bookings
  for each row execute function sync_booking_resources();

-- ============ 1.22 RECURRING ============
create index appointments_series on appointments(series_id) where series_id is not null;

-- ============ 1.24 BLOCKED TIME ============
create table blocks (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references tenants(id) on delete cascade,
  staff_id   uuid, -- null = the whole salon
  start_at   timestamptz not null,
  end_at     timestamptz not null,
  reason     text not null default 'other' check (reason in ('break','meeting','other')),
  note       text check (length(note) <= 200),
  created_at timestamptz not null default now(),
  check (end_at > start_at),
  foreign key (tenant_id, staff_id) references staff(tenant_id, id) on delete cascade
);
create index blocks_tenant_start on blocks(tenant_id, start_at);

-- ============ 1.26 ARRIVAL TIME ============
alter table appointments add column arrived_at timestamptz;
-- A trigger, so staff who may only update their own lines (my-bookings:update) still record it.
create function record_arrival() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update appointments set arrived_at = coalesce(arrived_at, now()) where id = new.appointment_id;
  return null;
end $$;
create trigger bookings_arrival after update of status on bookings for each row
  when (new.status = 'arrived' and old.status is distinct from 'arrived') execute function record_arrival();

-- ============ 1.27 CLIENT ALERTS ============
alter table customers add column alerts text[] not null default '{}'
  check (cardinality(alerts) <= 10 and length(array_to_string(alerts, '')) <= 400);

-- The audit log (007) also keeps alert changes.
create or replace function audit_customer() returns trigger
language plpgsql security definer set search_path = public as $$
declare o jsonb; n jsonb;
begin
  if old.anonymised_at is null and new.anonymised_at is not null then
    update audit_log set before = null, after = null where entity = 'customer' and entity_id = new.id;
    perform audit(new.tenant_id, 'customer.erased', 'customer', new.id, null, null, null);
  else
    select jsonb_object_agg(k, v) into o from jsonb_each(to_jsonb(old)) e(k, v)
     where k in ('name','email','phone','notes','alerts') and v is distinct from to_jsonb(new) -> k;
    select jsonb_object_agg(k, to_jsonb(new) -> k) into n from jsonb_object_keys(o) k;
    perform audit(new.tenant_id, 'customer.updated', 'customer', new.id, null, o, n);
  end if;
  return null;
end $$;
drop trigger customers_audit on customers;
create trigger customers_audit after update on customers for each row
  when ((old.name, old.email, old.phone, old.notes, old.alerts, old.anonymised_at)
        is distinct from (new.name, new.email, new.phone, new.notes, new.alerts, new.anonymised_at))
  execute function audit_customer();

-- ============ 1.28 CANCELLATION POLICY ============
-- The manage link stops cancelling and rescheduling this many hours ahead (null = the minimum notice only).
-- Fees are shown with the policy; they're charged to the client's balance once POS has one (1.53).
alter table tenants
  add column cancel_window_hours int check (cancel_window_hours between 0 and 336),
  add column late_cancel_fee numeric(10,2) check (late_cancel_fee >= 0),
  add column no_show_fee numeric(10,2) check (no_show_fee >= 0);

-- ============ GRANTS AND POLICIES ============
grant select, insert, update, delete on
  service_categories, staff_levels, service_level_prices, service_addons, bundles, bundle_services,
  resources, service_resources, blocks
to app_user;
grant select on booking_resources to app_user;

do $$
declare t text; p text;
begin
  for t, p in select * from (values
      ('service_categories','services:manage'), ('service_addons','services:manage'), ('bundles','services:manage'),
      ('bundle_services','services:manage'), ('resources','services:manage'), ('service_resources','services:manage'),
      ('staff_levels','staff:manage'), ('service_level_prices','prices:update'), ('blocks','bookings:update')) v loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy %I on %I for select using (is_member(tenant_id))', t || '_read', t);
    execute format('create policy %I on %I for all using (has_perm(tenant_id, %L)) with check (has_perm(tenant_id, %L))',
                   t || '_write', t, p, p);
  end loop;
end $$;
alter table booking_resources enable row level security;
create policy booking_resources_read on booking_resources for select using (is_member(tenant_id));
