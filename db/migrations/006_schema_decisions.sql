-- Phase 1 schema decisions (docs/phase-1-todo.md §1): D1 appointments, D2 statuses, D3 sales ledger, D4 tax, D5 messages.
-- D6 (decision only): one location per salon in Phase 1. Nothing here has a location_id; Phase 3 adds it everywhere at once.

-- ============ D1 APPOINTMENTS ============
-- An appointment is one visit. Each bookings row is one service line of it and keeps the staff, service, time, price
-- and the no_overlap guard. What belongs to the visit as a whole lives here.
create table appointments (
  id                uuid primary key default gen_random_uuid(),
  tenant_id         uuid not null references tenants(id) on delete cascade,
  customer_id       uuid not null,
  source            text not null default 'online' check (source in ('online','manual')),
  customer_note     text,
  internal_note     text,
  manage_token_hash text,           -- sha256 of the token in the email link
  reminder_sent_at  timestamptz,
  series_id         uuid,           -- recurring appointments (1.22) share one; null = a one-off visit
  created_at        timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, id, customer_id), -- target of the bookings FK below
  foreign key (tenant_id, customer_id) references customers(tenant_id, id)
);

-- One appointment per existing booking, with the booking's id.
insert into appointments (id, tenant_id, customer_id, source, customer_note, internal_note, manage_token_hash, reminder_sent_at, created_at)
select id, tenant_id, customer_id, source, customer_note, internal_note, manage_token_hash, reminder_sent_at, created_at from bookings;

-- bookings.customer_id stays: RLS and most queries read it. The FK keeps it equal to the appointment's customer
-- and follows it when the appointment changes customer (duplicate merge, 1.40).
alter table bookings add column appointment_id uuid;
update bookings set appointment_id = id;
alter table bookings
  alter column appointment_id set not null,
  add foreign key (tenant_id, appointment_id, customer_id)
    references appointments(tenant_id, id, customer_id) on update cascade on delete cascade,
  drop column source, drop column customer_note, drop column internal_note,
  drop column manage_token_hash, drop column reminder_sent_at; -- also drops the bookings_reminder index
create index bookings_appointment on bookings(appointment_id);

grant select, insert, update on appointments to app_user;
alter table appointments enable row level security;
-- Same reach as bookings: bookings:view sees every visit, my-bookings:view the visits with a line on your staff profile.
create policy appointments_read on appointments for select using (
  has_perm(tenant_id, 'bookings:view') or (has_perm(tenant_id, 'my-bookings:view') and exists (
    select 1 from bookings b where b.tenant_id = appointments.tenant_id and b.appointment_id = appointments.id
                               and b.staff_id = my_staff_id(appointments.tenant_id))));
create policy appointments_insert on appointments for insert with check (has_perm(tenant_id, 'bookings:create'));
-- bookings:update writes notes and rotates the manage link on a move; customers:delete clears an erased customer's notes.
create policy appointments_update on appointments for update
  using (has_perm(tenant_id, 'bookings:update') or has_perm(tenant_id, 'customers:delete'))
  with check (has_perm(tenant_id, 'bookings:update') or has_perm(tenant_id, 'customers:delete'));

-- ============ D2 STATUSES ============
-- booked: not confirmed yet (the reminder's confirm link, 1.66, moves it to confirmed). arrived, in_service: 1.26.
-- Every status but cancelled and no_show holds the staff member's time.
-- my-bookings:update needs no policy change: bookings_update (004) doesn't look at status.
alter table bookings
  drop constraint bookings_status_check,
  add constraint bookings_status_check
    check (status in ('booked','confirmed','arrived','in_service','completed','no_show','cancelled')),
  drop constraint no_overlap,
  add constraint no_overlap exclude using gist (
    staff_id with =,
    tstzrange(start_at, end_at, '[)') with &&
  ) where (status not in ('cancelled','no_show'));
create index bookings_upcoming on bookings(start_at) where status in ('booked','confirmed');

-- ============ D4 TAX ============
create table tax_rates (
  id        uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  name      text not null check (length(name) between 1 and 50),
  rate      numeric(5,2) not null check (rate >= 0 and rate < 100), -- percent
  unique (tenant_id, id)
);
-- true: listed prices already include tax. That's what customers pay today, so adding a rate never raises a price.
alter table tenants add column prices_include_tax boolean not null default true;
-- Products point to a rate too, once they exist (1.60).
alter table services add column tax_rate_id uuid,
  add foreign key (tenant_id, tax_rate_id) references tax_rates(tenant_id, id) on delete set null (tax_rate_id);

grant select, insert, update, delete on tax_rates to app_user;
alter table tax_rates enable row level security;
create policy tax_rates_read on tax_rates for select using (is_member(tenant_id));
create policy tax_rates_write on tax_rates for all
  using (has_perm(tenant_id, 'settings:update')) with check (has_perm(tenant_id, 'settings:update'));

-- ============ D3 SALES LEDGER ============
-- Revenue comes from here once POS (§6) writes to it; until then reports keep reading bookings.price.
-- Not granted to app_user yet: POS adds the grants and policies together with the sales:* permissions (1.04).
create table sales (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references tenants(id) on delete cascade,
  number         int,  -- gapless invoice number per salon (1.51); null while the sale is open
  customer_id    uuid, -- null = walk-in
  appointment_id uuid,
  status         text not null default 'open' check (status in ('open','paid','part_paid','void','refunded')),
  subtotal       numeric(10,2) not null default 0,
  discount       numeric(10,2) not null default 0,
  tax            numeric(10,2) not null default 0,
  total          numeric(10,2) not null default 0,
  created_by     uuid default current_app_user(),
  created_at     timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, number),
  foreign key (tenant_id, customer_id) references customers(tenant_id, id),
  foreign key (tenant_id, appointment_id) references appointments(tenant_id, id)
);
create index sales_tenant_created on sales(tenant_id, created_at);

create table sale_lines (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references tenants(id) on delete cascade,
  sale_id    uuid not null,
  kind       text not null check (kind in ('service','product','gift_card')),
  item_id    uuid,          -- the service, product or gift card; no FK, the table depends on kind
  name       text not null, -- snapshot for receipts
  staff_id   uuid,
  quantity   int not null default 1 check (quantity > 0),
  unit_price numeric(10,2) not null,
  discount   numeric(10,2) not null default 0 check (discount >= 0),
  tax_rate   numeric(5,2) not null default 0, -- percent, snapshot of the rate (D4)
  tax        numeric(10,2) not null default 0,
  total      numeric(10,2) not null,
  commission numeric(10,2), -- worked out when the line is paid and kept, so rule changes don't alter past pay (1.57)
  foreign key (tenant_id, sale_id) references sales(tenant_id, id) on delete cascade,
  foreign key (tenant_id, staff_id) references staff(tenant_id, id)
);
create index sale_lines_sale on sale_lines(sale_id);

-- Money in and out. No cascade from sales: a sale with payments can't be deleted, only voided or refunded.
create table payments (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants(id) on delete cascade,
  sale_id     uuid not null,
  method      text not null check (method in ('cash','card','bank','gift_card','other')),
  amount      numeric(10,2) not null check (amount <> 0), -- negative = refund
  gateway_ref text, -- the gateway's payment id; card data is never stored (1.81)
  created_by  uuid default current_app_user(),
  created_at  timestamptz not null default now(),
  foreign key (tenant_id, sale_id) references sales(tenant_id, id)
);
create index payments_sale on payments(sale_id);

create table tips (
  id        uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  sale_id   uuid not null,
  staff_id  uuid not null,
  amount    numeric(10,2) not null check (amount > 0),
  foreign key (tenant_id, sale_id) references sales(tenant_id, id) on delete cascade,
  foreign key (tenant_id, staff_id) references staff(tenant_id, id)
);
create index tips_sale on tips(sale_id);

alter table sales enable row level security;
alter table sale_lines enable row level security;
alter table payments enable row level security;
alter table tips enable row level security;

-- ============ D5 MESSAGING LOG ============
-- One row per message sent through send() in src/lib/email.ts. Written through `pool`; not granted to app_user
-- until a page shows it (1.69). Customer erasure blanks the recipient.
create table messages (
  id          bigint generated always as identity primary key,
  tenant_id   uuid not null references tenants(id) on delete cascade,
  channel     text not null check (channel in ('email','sms','whatsapp')),
  recipient   text not null,
  template    text not null, -- confirmation, reminder, invite, …
  status      text not null check (status in ('sent','failed','skipped')), -- delivery webhooks (§9) add more
  provider_id text,
  cost        numeric(10,4),
  error       text,
  created_at  timestamptz not null default now()
);
create index messages_tenant on messages(tenant_id, created_at desc);
alter table messages enable row level security;
