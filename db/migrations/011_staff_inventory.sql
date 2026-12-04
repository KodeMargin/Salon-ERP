-- Phase 1 §7 staff (1.54, 1.56–1.59) and §8 inventory (1.60–1.64) (docs/phase-1-todo.md), with products at the till (1.43)
-- going back into stock when refunded or voided (1.48).

-- ============ PERMISSIONS (1.04) ============
insert into permissions (name) values ('commission:manage'), ('inventory:manage');
-- Manager runs the stock room. Commission is pay: Owner only by default, like audit:view.
insert into role_templates (role_name, permission) values ('Manager', 'inventory:manage');
insert into role_permissions (tenant_id, role_id, permission)
select tenant_id, id, 'inventory:manage' from roles where is_system and name = 'Manager' on conflict do nothing;
delete from role_permission_audit where permission = 'inventory:manage'; -- the backfill isn't anyone's change

-- ============ 1.54 STAFF PHONE ============
alter table staff add column phone text check (phone ~ '^\+[1-9][0-9]{6,14}$'); -- E.164, like customers

-- ============ 1.56 TIME OFF REQUESTS ============
-- Existing rows were entered by managers, so they're approved. Only approved time off blocks the calendar (src/lib/booking.ts).
alter table staff_time_off
  add column status text not null default 'approved' check (status in ('pending','approved','rejected')),
  add column requested_by uuid default current_app_user(),
  add column created_at timestamptz not null default now();
-- A member with a staff profile asks for their own, and can withdraw it while it's pending. Deciding is staff:manage
-- (staff_time_off_write, 004), which may also enter approved time off directly.
create policy staff_time_off_request on staff_time_off for insert
  with check (staff_id = my_staff_id(tenant_id) and status = 'pending');
create policy staff_time_off_withdraw on staff_time_off for delete
  using (staff_id = my_staff_id(tenant_id) and status = 'pending');

-- ============ 1.59 ATTENDANCE ============
create table attendance (
  id        uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  staff_id  uuid not null,
  clock_in  timestamptz not null default now(),
  clock_out timestamptz, -- null = still clocked in
  check (clock_out > clock_in),
  foreign key (tenant_id, staff_id) references staff(tenant_id, id) on delete cascade
);
create unique index attendance_one_open on attendance(staff_id) where clock_out is null;
create index attendance_staff on attendance(tenant_id, staff_id, clock_in desc);

-- Staff clock themselves in and out at the current time, nothing else. staff:manage enters and fixes any shift.
create function attendance_guard() returns trigger language plpgsql as $$
begin
  if current_app_user() is null or has_perm(new.tenant_id, 'staff:manage') then return new; end if;
  if tg_op = 'INSERT' then
    new.clock_in := now();
    new.clock_out := null;
  elsif old.clock_out is not null then
    raise exception 'staff:manage is needed to change a finished shift' using errcode = '42501';
  else
    new.staff_id := old.staff_id;
    new.clock_in := old.clock_in;
    new.clock_out := now();
  end if;
  return new;
end $$;
create trigger attendance_guard before insert or update on attendance for each row execute function attendance_guard();

-- 1.05: every change except someone clocking themselves in or out now.
create function audit_attendance() returns trigger
language plpgsql security definer set search_path = public as $$
declare r attendance := case tg_op when 'DELETE' then old else new end;
begin
  if tg_op <> 'DELETE' and new.staff_id is not distinct from my_staff_id(new.tenant_id)
     and (tg_op = 'INSERT' and new.clock_in = now() and new.clock_out is null
          or tg_op = 'UPDATE' and old.clock_out is null and new.clock_in = old.clock_in and new.clock_out = now()) then
    return null;
  end if;
  perform audit(r.tenant_id, 'attendance.' || case tg_op when 'INSERT' then 'added' when 'UPDATE' then 'changed' else 'deleted' end,
                'attendance', r.id, (select name from staff where id = r.staff_id),
                case when tg_op <> 'INSERT' then jsonb_build_object('clock_in', old.clock_in, 'clock_out', old.clock_out) end,
                case when tg_op <> 'DELETE' then jsonb_build_object('clock_in', new.clock_in, 'clock_out', new.clock_out) end);
  return null;
end $$;
create trigger attendance_audit after insert or update or delete on attendance for each row execute function audit_attendance();

-- ============ 1.64 SUPPLIERS ============
create table suppliers (
  id        uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  name      text not null check (length(name) between 1 and 100),
  contact   text check (length(contact) <= 100),
  email     text check (length(email) <= 200),
  phone     text check (phone ~ '^\+[1-9][0-9]{6,14}$'),
  notes     text check (length(notes) <= 1000),
  unique (tenant_id, id)
);

-- ============ 1.60 PRODUCTS, 1.62 RETAIL VS PROFESSIONAL, 1.63 REORDER LEVEL ============
create table products (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references tenants(id) on delete cascade,
  name          text not null check (length(name) between 1 and 100),
  sku           text check (length(sku) between 1 and 50),
  barcode       text check (length(barcode) between 1 and 50),
  brand         text check (length(brand) <= 100),
  supplier_id   uuid,
  cost          numeric(10,2) check (cost >= 0),
  price         numeric(10,2) not null default 0 check (price >= 0), -- retail price
  tax_rate_id   uuid,
  usage         text not null default 'retail' check (usage in ('retail','professional','both')), -- professional: never sold at the till
  -- On hand, kept by stock_movements only (see the column grants below). Negative = sold more than was counted in.
  retail_stock  int not null default 0,
  pro_stock     int not null default 0,
  reorder_level int check (reorder_level >= 0), -- low when retail + professional stock is at or below it; null = no alert
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, supplier_id) references suppliers(tenant_id, id) on delete set null (supplier_id),
  foreign key (tenant_id, tax_rate_id) references tax_rates(tenant_id, id) on delete set null (tax_rate_id)
);
create unique index products_sku on products(tenant_id, lower(sku)) where sku is not null;
create unique index products_barcode on products(tenant_id, barcode) where barcode is not null;

-- ============ 1.61 STOCK MOVEMENTS ============
-- Append-only. Each one moves stock on hand in the same transaction (trigger below).
create table stock_movements (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references tenants(id) on delete cascade,
  product_id uuid not null,
  stock      text not null check (stock in ('retail','pro')),
  kind       text not null check (kind in ('in','sale','refund','adjust')),
  quantity   int not null check (quantity <> 0), -- negative = out
  note       text check (length(note) <= 200),
  sale_id    uuid, -- sale and refund movements
  created_by uuid default current_app_user(),
  created_at timestamptz not null default now(),
  check (kind <> 'adjust' or note is not null), -- an adjustment says why
  foreign key (tenant_id, product_id) references products(tenant_id, id), -- a product with history is made inactive, not deleted
  foreign key (tenant_id, sale_id) references sales(tenant_id, id)
);
create index stock_movements_product on stock_movements(product_id, created_at desc);

create function stock_on_hand() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update products set retail_stock = retail_stock + case new.stock when 'retail' then new.quantity else 0 end,
                      pro_stock    = pro_stock    + case new.stock when 'pro'    then new.quantity else 0 end
   where tenant_id = new.tenant_id and id = new.product_id;
  return null;
end $$;
create trigger stock_movements_on_hand after insert on stock_movements for each row execute function stock_on_hand();

-- 1.43, 1.62: a product sold at the till leaves retail stock, and only retail products can be sold.
-- 1.48: a refunded line comes back. security definer: whoever checks out or refunds needn't hold inventory:manage.
create function sale_line_stock() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if not exists (select 1 from products where tenant_id = new.tenant_id and id = new.item_id and usage <> 'professional') then
      raise exception 'product % is not for sale', new.item_id; -- the checkout action refuses it first, in words
    end if;
    insert into stock_movements (tenant_id, product_id, stock, kind, quantity, sale_id)
    values (new.tenant_id, new.item_id, 'retail', 'sale', -new.quantity, new.sale_id);
  else
    insert into stock_movements (tenant_id, product_id, stock, kind, quantity, sale_id)
    values (new.tenant_id, new.item_id, 'retail', 'refund', new.quantity, new.sale_id);
  end if;
  return null;
end $$;
create trigger sale_lines_stock after insert on sale_lines for each row
  when (new.kind = 'product') execute function sale_line_stock();
create trigger sale_lines_restock after update of refund_id on sale_lines for each row
  when (new.kind = 'product' and old.refund_id is null and new.refund_id is not null) execute function sale_line_stock();

-- A void marks no lines refunded, so it puts back every product line that wasn't refunded already.
create function sale_void_restock() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into stock_movements (tenant_id, product_id, stock, kind, quantity, sale_id)
  select tenant_id, item_id, 'retail', 'refund', quantity, sale_id from sale_lines
   where sale_id = new.id and kind = 'product' and refund_id is null;
  return null;
end $$;
create trigger sales_void_restock after update of status on sales for each row
  when (new.status = 'void' and old.status <> 'void') execute function sale_void_restock();

-- ============ 1.57 COMMISSION ============
-- Per staff member: a rule for a service, a product or a service category, else their default (all three null).
-- Either a percent of the line's price after discounts and before tax, or a fixed amount per unit.
create table commission_rules (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants(id) on delete cascade,
  staff_id    uuid not null,
  category_id uuid,
  service_id  uuid,
  product_id  uuid,
  pct         numeric(5,2) check (pct between 0 and 100),
  fixed       numeric(10,2) check (fixed >= 0),
  check ((pct is null) <> (fixed is null)),
  check (num_nonnulls(category_id, service_id, product_id) <= 1),
  foreign key (tenant_id, staff_id) references staff(tenant_id, id) on delete cascade,
  foreign key (tenant_id, category_id) references service_categories(tenant_id, id) on delete cascade,
  foreign key (tenant_id, service_id) references services(tenant_id, id) on delete cascade,
  foreign key (tenant_id, product_id) references products(tenant_id, id) on delete cascade
);
-- One rule per staff member and target; the default's target is the staff member.
create unique index commission_rules_one on commission_rules(staff_id, coalesce(service_id, product_id, category_id, staff_id));

-- Worked out when the line is written at checkout and kept on it, so later rule changes don't alter past pay.
-- The item's own rule wins, then its category's, then the default; none = 0. Gift cards and lines without staff earn none.
-- security definer: rules are commission:manage's to read, the desk only checks out.
create function sale_line_commission() returns trigger
language plpgsql security definer set search_path = public as $$
declare r commission_rules;
begin
  if new.staff_id is null or new.kind = 'gift_card' then return new; end if;
  select * into r from commission_rules c
   where c.tenant_id = new.tenant_id and c.staff_id = new.staff_id
     and (new.kind = 'service' and c.service_id = new.item_id
          or new.kind = 'product' and c.product_id = new.item_id
          or new.kind = 'service' and c.category_id = (select category_id from services where tenant_id = new.tenant_id and id = new.item_id)
          or num_nonnulls(c.category_id, c.service_id, c.product_id) = 0)
   order by c.service_id is null and c.product_id is null, c.category_id is null
   limit 1;
  new.commission := coalesce(round(r.pct * (new.total - new.tax) / 100, 2), r.fixed * new.quantity, 0);
  return new;
end $$;
create trigger sale_lines_commission before insert on sale_lines for each row execute function sale_line_commission();

-- ============ GRANTS AND POLICIES ============
-- Stock on hand only moves through stock_movements: app_user may write every other column.
grant select, delete on products to app_user;
grant insert (tenant_id, name, sku, barcode, brand, supplier_id, cost, price, tax_rate_id, usage, reorder_level, is_active),
      update (name, sku, barcode, brand, supplier_id, cost, price, tax_rate_id, usage, reorder_level, is_active) on products to app_user;
grant select, insert on stock_movements to app_user;
grant select, insert, update, delete on suppliers, commission_rules, attendance to app_user;
alter table products enable row level security;
alter table stock_movements enable row level security;
alter table suppliers enable row level security;
alter table commission_rules enable row level security;
alter table attendance enable row level security;

-- The till sells products; inventory:manage keeps them.
create policy products_read on products for select
  using (has_perm(tenant_id, 'inventory:manage') or has_perm(tenant_id, 'sales:view') or has_perm(tenant_id, 'sales:create'));
create policy products_write on products for all
  using (has_perm(tenant_id, 'inventory:manage')) with check (has_perm(tenant_id, 'inventory:manage'));
create policy stock_movements_read on stock_movements for select using (has_perm(tenant_id, 'inventory:manage'));
create policy stock_movements_insert on stock_movements for insert with check (has_perm(tenant_id, 'inventory:manage'));
create policy suppliers_all on suppliers for all
  using (has_perm(tenant_id, 'inventory:manage')) with check (has_perm(tenant_id, 'inventory:manage'));
create policy commission_rules_all on commission_rules for all
  using (has_perm(tenant_id, 'commission:manage')) with check (has_perm(tenant_id, 'commission:manage'));

-- 1.58: the commission and tips report reads sales without sales:view.
create policy sales_commission_read on sales for select using (has_perm(tenant_id, 'commission:manage'));
create policy sale_lines_commission_read on sale_lines for select using (has_perm(tenant_id, 'commission:manage'));
create policy tips_commission_read on tips for select using (has_perm(tenant_id, 'commission:manage'));

-- Attendance: your own shifts, or everyone's with staff:view. Clocking is yours (attendance_guard), fixing is staff:manage.
create policy attendance_read on attendance for select
  using (has_perm(tenant_id, 'staff:view') or staff_id = my_staff_id(tenant_id));
create policy attendance_insert on attendance for insert
  with check (has_perm(tenant_id, 'staff:manage') or staff_id = my_staff_id(tenant_id));
create policy attendance_update on attendance for update
  using (has_perm(tenant_id, 'staff:manage') or staff_id = my_staff_id(tenant_id))
  with check (has_perm(tenant_id, 'staff:manage') or staff_id = my_staff_id(tenant_id));
create policy attendance_delete on attendance for delete using (has_perm(tenant_id, 'staff:manage'));
