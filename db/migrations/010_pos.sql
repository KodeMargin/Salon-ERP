-- Phase 1 §6 POS (docs/phase-1-todo.md) on the D3 sales ledger (006): checkout (1.42), gift cards (1.43), discounts (1.44),
-- tax (1.45, the maths is src/lib/money.ts), split payments (1.46), tips (1.47), refunds and voids (1.48), invoice numbers (1.51),
-- the cash drawer (1.52) and balances (1.53). The gateway (1.50) comes separately; products join the cart with §8.
--
-- A sale is written once, at checkout, already priced and numbered: it's paid, or part-paid with the rest on the client's
-- balance. Later money is a payments row (positive: paid off; negative: refunded or voided).

-- ============ PERMISSIONS (1.04) ============
insert into permissions (name) values
  ('sales:view'), ('sales:create'), ('sales:discount'), ('sales:discount-over-limit'), ('sales:refund'), ('cash:close');
-- Manager: all of them. Receptionist: the desk (check out, discount within the limit, close the drawer).
insert into role_templates (role_name, permission)
select 'Manager', unnest(array['sales:view','sales:create','sales:discount','sales:discount-over-limit','sales:refund','cash:close'])
union all
select 'Receptionist', unnest(array['sales:view','sales:create','sales:discount','cash:close']);
insert into role_permissions (tenant_id, role_id, permission)
select r.tenant_id, r.id, rt.permission from roles r join role_templates rt on rt.role_name = r.name
 where r.is_system and (rt.permission like 'sales:%' or rt.permission like 'cash:%')
on conflict do nothing;
delete from role_permission_audit where permission like 'sales:%' or permission like 'cash:%'; -- the backfill isn't anyone's change

-- ============ SETTINGS ============
alter table tenants
  -- 1.44: discounts above this percent of the bill need sales:discount-over-limit. null = no limit.
  add column discount_limit_pct numeric(5,2) check (discount_limit_pct between 0 and 100),
  -- 1.51: the last invoice number. Taken inside the sale's transaction, so a rollback gives it back: no gaps.
  add column last_sale_number int not null default 0;

-- ============ SALES ============
alter table sales
  add column tax_inclusive boolean not null default true, -- the salon's setting when sold, so a reprint matches
  add column discount_approved_by uuid; -- 1.44: who allowed a discount over the limit
alter table sale_lines add column position smallint not null default 0; -- the order on the receipt
create unique index sales_appointment_once on sales(appointment_id) where status <> 'void';
create index sales_customer on sales(customer_id) where customer_id is not null;

-- Numbers every sale and checks the approval: only someone with sales:discount-over-limit can be the approver, and it's them.
create function sales_before_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.discount_approved_by is not null then
    if not has_perm(new.tenant_id, 'sales:discount-over-limit') then
      raise exception 'sales:discount-over-limit is needed for this discount' using errcode = '42501';
    end if;
    new.discount_approved_by := current_app_user();
  end if;
  update tenants set last_sale_number = last_sale_number + 1 where id = new.tenant_id returning last_sale_number into new.number;
  return new;
end $$;
create trigger sales_number before insert on sales for each row execute function sales_before_insert();

-- 1.42: checking a visit out completes it. 1.44: approvals go to the audit log.
create function sales_after_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.discount_approved_by is not null then
    perform audit(new.tenant_id, 'sale.discount_approved', 'sale', new.id, new.number::text,
                  jsonb_build_object('subtotal', new.subtotal, 'customer_id', new.customer_id), jsonb_build_object('discount', new.discount));
  end if;
  if new.appointment_id is not null then
    update bookings set status = 'completed'
     where tenant_id = new.tenant_id and appointment_id = new.appointment_id and status in ('booked','confirmed','arrived','in_service');
  end if;
  return null;
end $$;
create trigger sales_checkout after insert on sales for each row execute function sales_after_insert();

-- ============ 1.43 GIFT CARDS (minimal: a code and a balance; full gift cards are 2.07) ============
create table gift_cards (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references tenants(id) on delete cascade,
  code       text not null check (code ~ '^[A-Z0-9]{12}$'),
  initial    numeric(10,2) not null check (initial > 0),
  balance    numeric(10,2) not null check (balance >= 0 and balance <= initial),
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, code)
);
alter table payments add column gift_card_id uuid,
  add foreign key (tenant_id, gift_card_id) references gift_cards(tenant_id, id),
  add check ((method = 'gift_card') = (gift_card_id is not null));

-- A gift card payment takes from the card; its reversal (a void) puts it back. The checks refuse an overdrawn card (23514).
create function gift_card_balance() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update gift_cards set balance = balance - new.amount where tenant_id = new.tenant_id and id = new.gift_card_id;
  return null;
end $$;
create trigger payments_gift_card after insert on payments for each row
  when (new.gift_card_id is not null) execute function gift_card_balance();

-- ============ 1.48 REFUNDS AND VOIDS ============
-- void: the whole sale, every payment reversed, while the day is open. refund: chosen lines, any time; the money paid back
-- is what was paid beyond what's still owed (amount), by one method. Tips aren't refunded.
create table refunds (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references tenants(id) on delete cascade,
  sale_id    uuid not null,
  kind       text not null check (kind in ('void','refund')),
  amount     numeric(10,2) not null check (amount >= 0),
  method     text check (method in ('cash','card','bank','other')), -- null for a void: each payment goes back its own way
  reason     text not null check (length(reason) between 1 and 300),
  created_by uuid default current_app_user(),
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, sale_id) references sales(tenant_id, id)
);
alter table sale_lines add column refund_id uuid, add foreign key (tenant_id, refund_id) references refunds(tenant_id, id);

-- Replaces 007's status trigger: a partial refund changes no status, and the reason belongs in the log.
-- Deferred to commit, so the lines the refund marks are linked by then.
drop trigger sales_audit on sales;
drop function audit_sale();
create function audit_refund() returns trigger
language plpgsql security definer set search_path = public as $$
declare s sales;
begin
  select * into s from sales where id = new.sale_id;
  perform audit(new.tenant_id, case new.kind when 'void' then 'sale.voided' else 'sale.refunded' end, 'sale', new.sale_id, s.number::text,
                jsonb_build_object('total', s.total, 'customer_id', s.customer_id),
                jsonb_build_object('amount', new.amount, 'reason', new.reason,
                                   'lines', (select jsonb_agg(name) from sale_lines where refund_id = new.id)));
  return null;
end $$;
create constraint trigger refunds_audit after insert on refunds deferrable initially deferred
  for each row execute function audit_refund();

-- ============ 1.53 BALANCES ============
-- What the client still owes on a sale: lines not refunded, plus tips, less every payment. A void owes nothing.
create function sale_owed(s sales) returns numeric language sql stable as $$
  select case when s.status = 'void' then 0 else
    coalesce((select sum(total) from sale_lines where sale_id = s.id and refund_id is null), 0)
    + coalesce((select sum(amount) from tips where sale_id = s.id), 0)
    - coalesce((select sum(amount) from payments where sale_id = s.id), 0) end
$$;

-- ============ 1.52 CASH DRAWER ============
create table cash_sessions (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references tenants(id) on delete cascade,
  opened_at     timestamptz not null default now(),
  opened_by     uuid default current_app_user(),
  opening_float numeric(10,2) not null check (opening_float >= 0),
  closed_at     timestamptz,
  closed_by     uuid,
  counted       numeric(10,2) check (counted >= 0),
  expected      numeric(10,2), -- set by the trigger below when the drawer closes
  unique (tenant_id, id),
  check ((closed_at is null) = (counted is null))
);
create unique index cash_sessions_one_open on cash_sessions(tenant_id) where closed_at is null;
create index cash_sessions_tenant on cash_sessions(tenant_id, opened_at desc);

create table cash_movements (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references tenants(id) on delete cascade,
  session_id uuid not null,
  amount     numeric(10,2) not null check (amount <> 0), -- negative = cash taken out
  reason     text not null check (length(reason) between 1 and 200),
  created_by uuid default current_app_user(),
  created_at timestamptz not null default now(),
  foreign key (tenant_id, session_id) references cash_sessions(tenant_id, id)
);

-- 1.48: a sale can be voided until its day is over: the salon's date has moved on, or the cash drawer has been closed since.
-- security definer: the drawer counts even for someone who can't see it (no cash:close).
create function sale_day_open(s sales) returns boolean language sql stable security definer set search_path = public as $$
  select (s.created_at at time zone t.timezone)::date = (now() at time zone t.timezone)::date
     and not exists (select 1 from cash_sessions x where x.tenant_id = s.tenant_id and x.closed_at > s.created_at)
    from tenants t where t.id = s.tenant_id
$$;

-- Takings by payment method while the drawer was open (the Z report, 1.77). security definer: cash:close is enough to see
-- them without sales:view.
create function cash_takings(session uuid) returns table (method text, amount numeric)
language sql stable security definer set search_path = public as $$
  select p.method, sum(p.amount) from cash_sessions s join payments p on p.tenant_id = s.tenant_id
   where s.id = session and has_perm(s.tenant_id, 'cash:close')
     and p.created_at >= s.opened_at and p.created_at < coalesce(s.closed_at, 'infinity')
   group by p.method order by p.method
$$;

-- Float + cash taken (refunds in cash are negative payments) + cash in/out.
create function cash_expected(session uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select s.opening_float + coalesce((select amount from cash_takings(session) where method = 'cash'), 0)
         + coalesce((select sum(amount) from cash_movements where session_id = s.id), 0)
    from cash_sessions s where s.id = session and has_perm(s.tenant_id, 'cash:close')
$$;

create function cash_close() returns trigger language plpgsql as $$
begin
  new.expected := cash_expected(new.id);
  new.closed_by := current_app_user();
  return new;
end $$;
create trigger cash_sessions_close before update of closed_at on cash_sessions for each row
  when (old.closed_at is null and new.closed_at is not null) execute function cash_close();

-- ============ GRANTS AND POLICIES ============
grant select, insert, update on sales, sale_lines, gift_cards, cash_sessions to app_user;
grant select, insert on payments, tips, refunds, cash_movements to app_user;
alter table gift_cards enable row level security;
alter table refunds enable row level security;
alter table cash_sessions enable row level security;
alter table cash_movements enable row level security;

do $$
declare t text;
begin
  foreach t in array array['sales','sale_lines','payments','tips','refunds','gift_cards'] loop
    execute format('create policy %I on %I for select using (has_perm(tenant_id, %L))', t || '_read', t, 'sales:view');
  end loop;
  foreach t in array array['cash_sessions','cash_movements'] loop
    execute format('create policy %I on %I for all using (has_perm(tenant_id, %L)) with check (has_perm(tenant_id, %L))',
                   t || '_write', t, 'cash:close', 'cash:close');
  end loop;
end $$;
create policy sales_insert on sales for insert with check (has_perm(tenant_id, 'sales:create'));
-- Status after a later payment (sales:create) or a refund (sales:refund).
create policy sales_update on sales for update
  using (has_perm(tenant_id, 'sales:create') or has_perm(tenant_id, 'sales:refund'))
  with check (has_perm(tenant_id, 'sales:create') or has_perm(tenant_id, 'sales:refund'));
create policy sale_lines_insert on sale_lines for insert with check (has_perm(tenant_id, 'sales:create'));
create policy sale_lines_update on sale_lines for update using (has_perm(tenant_id, 'sales:refund')) with check (has_perm(tenant_id, 'sales:refund'));
create policy payments_insert on payments for insert with check (has_perm(tenant_id, 'sales:create') or has_perm(tenant_id, 'sales:refund'));
create policy tips_insert on tips for insert with check (has_perm(tenant_id, 'sales:create'));
create policy refunds_insert on refunds for insert with check (has_perm(tenant_id, 'sales:refund'));
create policy gift_cards_insert on gift_cards for insert with check (has_perm(tenant_id, 'sales:create'));
-- Refunding or voiding the sale of an unused card empties it. Spending it is the payments trigger's.
create policy gift_cards_update on gift_cards for update using (has_perm(tenant_id, 'sales:refund')) with check (has_perm(tenant_id, 'sales:refund'));
