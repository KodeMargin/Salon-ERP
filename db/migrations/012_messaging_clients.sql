-- Phase 1 §9 messaging, email only for now (1.66 reminders, 1.69 templates; SMS and WhatsApp come later),
-- and §10 clients (1.35-1.41) (docs/phase-1-todo.md).

-- ============ 1.66 REMINDERS ============
-- Hours before the visit, one reminder email each (at most 3; empty = no reminders). Default: the 24 h reminder sent so far.
alter table tenants add column reminder_hours int[] not null default '{24}'
  check (cardinality(reminder_hours) <= 3 and 1 <= all(reminder_hours) and 336 >= all(reminder_hours));
-- The offsets an appointment has had its reminder for. Moving the visit clears it.
alter table appointments add column reminded_hours int[] not null default '{}';
update appointments set reminded_hours = '{24}' where reminder_sent_at is not null;
alter table appointments drop column reminder_sent_at;
-- New bookings wait for the customer's "Confirm" on their manage link (the reminder links to it), or the desk's.
alter table bookings alter column status set default 'booked';

-- ============ 1.69 MESSAGE TEMPLATES ============
-- A salon's own wording for a customer message. No row = the default in src/lib/email.ts.
-- Placeholders: {name} {service} {time} {stylist} {salon} {link}. Only email is sent for now.
create table message_templates (
  tenant_id uuid not null references tenants(id) on delete cascade,
  event     text not null check (event in ('confirmation','reminder','rescheduled','cancelled')),
  channel   text not null default 'email' check (channel in ('email','sms','whatsapp')),
  subject   text check (length(subject) between 1 and 200),
  body      text not null check (length(body) between 1 and 2000),
  primary key (tenant_id, event, channel)
);
grant select, insert, update, delete on message_templates to app_user;
alter table message_templates enable row level security;
create policy message_templates_read on message_templates for select using (is_member(tenant_id));
create policy message_templates_write on message_templates for all
  using (has_perm(tenant_id, 'settings:update')) with check (has_perm(tenant_id, 'settings:update'));

-- ============ 1.35, 1.37 CLIENT PROFILE AND PREFERENCES ============
alter table customers
  add column birthday           date,
  add column gender             text check (length(gender) <= 30),
  add column source             text check (length(source) <= 60), -- how they found the salon
  add column tags               text[] not null default '{}' check (cardinality(tags) <= 20 and length(array_to_string(tags, '')) <= 600),
  add column photo_key          text check (photo_key ~ '^customers/[0-9a-f-]{36}/[0-9a-f-]{36}\.(png|jpg|webp)$'),
  add column preferred_staff_id uuid,
  add column drink              text check (length(drink) <= 100),
  add column sensitivities      text check (length(sensitivities) <= 500),
  add column allergies          text check (length(allergies) <= 300), -- set = the "Allergy" alert (1.27), with this text
  add foreign key (tenant_id, preferred_staff_id) references staff(tenant_id, id) on delete set null (preferred_staff_id);
create index customers_tags on customers using gin (tags);

-- The audit log (007, 008) also keeps the new fields.
create or replace function audit_customer() returns trigger
language plpgsql security definer set search_path = public as $$
declare o jsonb; n jsonb;
begin
  if old.anonymised_at is null and new.anonymised_at is not null then
    update audit_log set before = null, after = null where entity = 'customer' and entity_id = new.id;
    perform audit(new.tenant_id, 'customer.erased', 'customer', new.id, null, null, null);
  else
    select jsonb_object_agg(k, v) into o from jsonb_each(to_jsonb(old)) e(k, v)
     where k in ('name','email','phone','notes','alerts','birthday','gender','source','tags','preferred_staff_id','drink','sensitivities','allergies')
       and v is distinct from to_jsonb(new) -> k;
    if o is null then return null; end if; -- only the photo changed
    select jsonb_object_agg(k, to_jsonb(new) -> k) into n from jsonb_object_keys(o) k;
    perform audit(new.tenant_id, 'customer.updated', 'customer', new.id, null, o, n);
  end if;
  return null;
end $$;
drop trigger customers_audit on customers;
create trigger customers_audit after update on customers for each row
  when ((old.name, old.email, old.phone, old.notes, old.alerts, old.anonymised_at, old.birthday, old.gender, old.source, old.tags,
         old.preferred_staff_id, old.drink, old.sensitivities, old.allergies)
        is distinct from (new.name, new.email, new.phone, new.notes, new.alerts, new.anonymised_at, new.birthday, new.gender, new.source, new.tags,
         new.preferred_staff_id, new.drink, new.sensitivities, new.allergies))
  execute function audit_customer();

-- ============ 1.38 FORMULA RECORDS ============
create table client_formulas (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references tenants(id) on delete cascade,
  customer_id    uuid not null,
  appointment_id uuid, -- the visit it was used on, if any
  staff_id       uuid,
  product        text not null check (length(product) between 1 and 200),
  ratio          text check (length(ratio) <= 50),
  developer      text check (length(developer) <= 50),
  processing_min int check (processing_min between 0 and 600),
  notes          text check (length(notes) <= 1000),
  created_by     uuid default current_app_user(),
  created_at     timestamptz not null default now(),
  foreign key (tenant_id, customer_id) references customers(tenant_id, id) on delete cascade,
  foreign key (tenant_id, appointment_id) references appointments(tenant_id, id) on delete set null (appointment_id),
  foreign key (tenant_id, staff_id) references staff(tenant_id, id) on delete set null (staff_id)
);
create index client_formulas_customer on client_formulas(customer_id, created_at desc);

-- ============ 1.41 MARKETING CONSENT ============
-- One row per channel the customer opted in to; withdrawing deletes it. Booking messages don't depend on it.
create table customer_consents (
  tenant_id   uuid not null references tenants(id) on delete cascade,
  customer_id uuid not null,
  channel     text not null check (channel in ('email','sms','whatsapp')),
  source      text not null check (source in ('online_booking','desk')),
  given_at    timestamptz not null default now(),
  given_by    uuid default current_app_user(), -- null = the customer, online
  primary key (customer_id, channel),
  foreign key (tenant_id, customer_id) references customers(tenant_id, id) on delete cascade
);

-- Both are read by whoever can see the customer (the customers policies apply inside these subqueries).
-- Stylists record formulas for customers they can see, under their own name; customers:update records and deletes any.
grant select, insert, delete on client_formulas, customer_consents to app_user;
alter table client_formulas enable row level security;
alter table customer_consents enable row level security;
create policy client_formulas_read on client_formulas for select using (
  exists (select 1 from customers c where c.tenant_id = client_formulas.tenant_id and c.id = client_formulas.customer_id));
create policy client_formulas_insert on client_formulas for insert with check (
  (has_perm(tenant_id, 'customers:update') or staff_id = my_staff_id(tenant_id))
  and exists (select 1 from customers c where c.tenant_id = client_formulas.tenant_id and c.id = client_formulas.customer_id));
create policy client_formulas_delete on client_formulas for delete
  using (has_perm(tenant_id, 'customers:update') or has_perm(tenant_id, 'customers:delete'));
create policy customer_consents_read on customer_consents for select using (
  exists (select 1 from customers c where c.tenant_id = customer_consents.tenant_id and c.id = customer_consents.customer_id));
create policy customer_consents_write on customer_consents for all
  using (has_perm(tenant_id, 'customers:update') or has_perm(tenant_id, 'customers:delete'))
  with check (has_perm(tenant_id, 'customers:update'));

-- ============ 1.40 DUPLICATE MERGE ============
-- Moves everything of `dup` onto `keep` in the caller's transaction, fills keep's blank fields from dup, then erases dup
-- (anonymised, like FR-47). security definer: it writes sales and visits the caller may not otherwise change; it checks
-- customers:delete itself. Returns dup's photo key when keep didn't take it, for the caller to delete from storage.
create function merge_customers(t uuid, keep uuid, dup uuid) returns text
language plpgsql security definer set search_path = public as $$
declare k customers; d customers;
begin
  if not has_perm(t, 'customers:delete') then
    raise exception 'customers:delete is needed to merge customers' using errcode = '42501';
  end if;
  select * into k from customers where tenant_id = t and id = keep and anonymised_at is null for update;
  select * into d from customers where tenant_id = t and id = dup and anonymised_at is null for update;
  if k.id is null or d.id is null or keep = dup then
    raise exception 'pick two different customers' using errcode = '22023';
  end if;

  update appointments set customer_id = keep where tenant_id = t and customer_id = dup; -- bookings follow (on update cascade)
  update sales set customer_id = keep where tenant_id = t and customer_id = dup;
  update client_formulas set customer_id = keep where tenant_id = t and customer_id = dup;
  insert into customer_consents (tenant_id, customer_id, channel, source, given_at, given_by)
  select tenant_id, keep, channel, source, given_at, given_by from customer_consents where customer_id = dup
  on conflict do nothing;
  delete from customer_consents where customer_id = dup;

  -- Erase dup first: that frees its email and phone (unique per salon) for keep.
  update customers set name = 'Merged customer', email = null, phone = null, notes = null, alerts = '{}', tags = '{}',
         birthday = null, gender = null, source = null, photo_key = null, preferred_staff_id = null, drink = null,
         sensitivities = null, allergies = null, anonymised_at = now()
   where id = dup;
  update customers set
    email = coalesce(k.email, d.email), phone = coalesce(k.phone, d.phone),
    notes = nullif(concat_ws(E'\n\n', k.notes, d.notes), ''),
    alerts = array(select distinct a from unnest(k.alerts || d.alerts) a order by a limit 10),
    tags = array(select distinct a from unnest(k.tags || d.tags) a order by a limit 20),
    birthday = coalesce(k.birthday, d.birthday), gender = coalesce(k.gender, d.gender), source = coalesce(k.source, d.source),
    photo_key = coalesce(k.photo_key, d.photo_key), preferred_staff_id = coalesce(k.preferred_staff_id, d.preferred_staff_id),
    drink = coalesce(k.drink, d.drink), sensitivities = coalesce(k.sensitivities, d.sensitivities),
    allergies = coalesce(k.allergies, d.allergies)
   where id = keep;
  perform audit(t, 'customer.merged', 'customer', keep, null, jsonb_build_object('merged_id', dup), null); -- no names: labels hold no personal data
  return case when k.photo_key is not null then d.photo_key end;
end $$;
revoke execute on function merge_customers(uuid, uuid, uuid) from public;
grant execute on function merge_customers(uuid, uuid, uuid) to app_user;
