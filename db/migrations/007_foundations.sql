-- Phase 1 §2 foundations (docs/phase-1-todo.md): the salon audit log (1.05) with its audit:view permission (1.04),
-- and the receipt template (1.08). Tax rates are D4 (006).

-- ============ 1.04 audit:view ============
-- Owner only by default (the Owner role holds every permission); owners grant it to other roles.
insert into permissions (name) values ('audit:view');

-- ============ 1.05 SALON AUDIT LOG ============
-- Append-only, written only by the triggers below (security definer). before/after hold the changed columns.
-- actor null = no login: the customer's manage link, cron, or the platform.
create table audit_log (
  id          bigint generated always as identity primary key,
  tenant_id   uuid not null references tenants(id) on delete cascade,
  actor       uuid,
  action      text not null, -- service.price_changed, booking.cancelled, customer.erased, sale.voided, …
  entity      text not null, -- service, booking, customer, sale
  entity_id   uuid not null,
  label       text,          -- what to show for the entity (a service name); never personal data
  before      jsonb,
  after       jsonb,
  occurred_at timestamptz not null default now()
);
create index audit_log_tenant on audit_log(tenant_id, occurred_at desc);
create index audit_log_entity on audit_log(entity_id);

grant select on audit_log to app_user;
alter table audit_log enable row level security;
create policy audit_log_read on audit_log for select using (has_perm(tenant_id, 'audit:view'));

create function audit(t uuid, act text, ent text, eid uuid, lbl text, b jsonb, a jsonb) returns void
language sql security definer set search_path = public as $$
  insert into audit_log (tenant_id, actor, action, entity, entity_id, label, before, after)
  select t, current_app_user(), act, ent, eid, lbl, b, a
   where exists (select 1 from tenants where id = t) -- not while the whole salon is being deleted
$$;
revoke execute on function audit(uuid, text, text, uuid, text, jsonb, jsonb) from public;

create function audit_service() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform audit(new.tenant_id, 'service.price_changed', 'service', new.id, new.name,
                jsonb_build_object('price', old.price, 'price_from', old.price_from),
                jsonb_build_object('price', new.price, 'price_from', new.price_from));
  return null;
end $$;
create trigger services_audit after update of price, price_from on services for each row
  when ((old.price, old.price_from) is distinct from (new.price, new.price_from)) execute function audit_service();

-- Cancel and undo-cancel (both need bookings:cancel), and deletes (only the owner role deletes, e.g. a whole appointment).
create function audit_booking() returns trigger
language plpgsql security definer set search_path = public as $$
declare act text := 'booking.deleted'; a jsonb;
begin
  if tg_op = 'UPDATE' then
    act := case when new.status = 'cancelled' then 'booking.cancelled' else 'booking.restored' end;
    a := jsonb_build_object('status', new.status);
  end if;
  perform audit(old.tenant_id, act, 'booking', old.id, (select name from services where id = old.service_id),
                jsonb_build_object('status', old.status, 'start_at', old.start_at, 'staff_id', old.staff_id, 'customer_id', old.customer_id), a);
  return null;
end $$;
create trigger bookings_audit_cancel after update of status on bookings for each row
  when ((old.status = 'cancelled') <> (new.status = 'cancelled')) execute function audit_booking();
create trigger bookings_audit_delete after delete on bookings for each row execute function audit_booking();

-- Edits keep the old and new values. Erasure logs no values and blanks the customer's earlier entries,
-- like it blanks their address in the message log.
create function audit_customer() returns trigger
language plpgsql security definer set search_path = public as $$
declare o jsonb; n jsonb;
begin
  if old.anonymised_at is null and new.anonymised_at is not null then
    update audit_log set before = null, after = null where entity = 'customer' and entity_id = new.id;
    perform audit(new.tenant_id, 'customer.erased', 'customer', new.id, null, null, null);
  else
    select jsonb_object_agg(k, v) into o from jsonb_each(to_jsonb(old)) e(k, v)
     where k in ('name','email','phone','notes') and v is distinct from to_jsonb(new) -> k;
    select jsonb_object_agg(k, to_jsonb(new) -> k) into n from jsonb_object_keys(o) k;
    perform audit(new.tenant_id, 'customer.updated', 'customer', new.id, null, o, n);
  end if;
  return null;
end $$;
create trigger customers_audit after update on customers for each row
  when ((old.name, old.email, old.phone, old.notes, old.anonymised_at)
        is distinct from (new.name, new.email, new.phone, new.notes, new.anonymised_at))
  execute function audit_customer();

-- Fires once POS (§6) writes sales. Discounts over the limit are logged by 1.44, which adds the approval.
create function audit_sale() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform audit(new.tenant_id, case new.status when 'void' then 'sale.voided' else 'sale.refunded' end, 'sale', new.id,
                new.number::text, jsonb_build_object('status', old.status, 'total', old.total), jsonb_build_object('status', new.status));
  return null;
end $$;
create trigger sales_audit after update of status on sales for each row
  when (new.status in ('void','refunded') and old.status is distinct from new.status) execute function audit_sale();

-- ============ 1.08 RECEIPT TEMPLATE ============
-- Printed on receipts and invoices (1.49, 1.51).
alter table tenants
  add column receipt_header    text check (length(receipt_header) <= 500),
  add column receipt_footer    text check (length(receipt_footer) <= 500),
  add column receipt_show_logo boolean not null default true,
  add column tax_id            text check (length(tax_id) <= 50);
