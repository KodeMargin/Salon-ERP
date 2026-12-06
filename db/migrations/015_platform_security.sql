-- Phase 1 §12 platform and §13 security, support, legal (docs/phase-1-todo.md): 1.02 self-signup, 1.03 2FA,
-- 1.06 plans and limits, 1.07 flags and consented support access, 1.79 auto-logout, 1.80 PINs, 1.81 field encryption,
-- 1.82 checklist and help link, 1.83 notifications, 1.84 booking terms.

-- ============ 1.83 NOTIFICATIONS ============
-- One row per person, so each has their own read_at. Written only by notify() (triggers); never personal data in the
-- title, so erasing a customer needn't touch it. Kept 90 days (cron/reminders deletes older ones).
create table notifications (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references tenants(id) on delete cascade,
  user_id    uuid not null references neon_auth."user"(id) on delete cascade,
  kind       text not null check (kind in ('low_stock','new_booking','time_off','failed_payment')),
  title      text not null,
  link       text check (link ~ '^/app/'),
  created_at timestamptz not null default now(),
  read_at    timestamptz
);
create index notifications_user on notifications(user_id, created_at desc);
grant select, update (read_at) on notifications to app_user;
alter table notifications enable row level security;
create policy notifications_own on notifications for all using (user_id = current_app_user()) with check (user_id = current_app_user());

-- Everyone in the salon holding `perm` (owners hold all), except whoever caused it.
create function notify(t uuid, perm text, k text, ttl text, lnk text) returns void
language sql security definer set search_path = public as $$
  insert into notifications (tenant_id, user_id, kind, title, link)
  select t, m.user_id, k, ttl, lnk
    from tenant_members m join roles r on r.tenant_id = m.tenant_id and r.id = m.role_id
   where m.tenant_id = t and m.user_id is distinct from current_app_user()
     and (r.is_owner or exists (select 1 from role_permissions rp where rp.role_id = r.id and rp.permission = perm))
$$;
revoke execute on function notify(uuid, text, text, text, text) from public;

-- Low stock: when retail + professional stock first drops to the reorder level.
create function notify_low_stock() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.reorder_level is not null and new.is_active
     and new.retail_stock + new.pro_stock <= new.reorder_level and old.retail_stock + old.pro_stock > new.reorder_level then
    perform notify(new.tenant_id, 'inventory:manage', 'low_stock', new.name || ' is low on stock', '/app/inventory/' || new.id);
  end if;
  return null;
end $$;
create trigger products_low_stock after update of retail_stock, pro_stock on products for each row execute function notify_low_stock();

create function notify_time_off() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform notify(new.tenant_id, 'staff:manage', 'time_off',
                 (select name from staff where id = new.staff_id) || ' asked for time off', '/app/staff/' || new.staff_id);
  return null;
end $$;
create trigger staff_time_off_notify after insert on staff_time_off for each row when (new.status = 'pending')
  execute function notify_time_off();

-- Online bookings, at commit (deferred): by then the visit has its service lines. No customer name in it.
create function notify_new_booking() returns trigger
language plpgsql security definer set search_path = public as $$
declare b record;
begin
  select bk.id, bk.start_at at time zone t.timezone local_start, v.name service into b
    from bookings bk join tenants t on t.id = bk.tenant_id join services v on v.id = bk.service_id
   where bk.appointment_id = new.id order by bk.start_at limit 1;
  if b.id is null then return null; end if;
  perform notify(new.tenant_id, 'bookings:view', 'new_booking',
                 'New online booking: ' || b.service || ', ' || to_char(b.local_start, 'Dy DD Mon HH24:MI'),
                 '/app/calendar?view=day&date=' || to_char(b.local_start, 'YYYY-MM-DD') || '&booking=' || b.id);
  return null;
end $$;
create constraint trigger appointments_notify after insert on appointments deferrable initially deferred
  for each row when (new.source = 'online') execute function notify_new_booking();

-- ============ 1.79 AUTO-LOGOUT, 1.80 PIN SWITCHING, 1.82 CHECKLIST, 1.84 BOOKING TERMS, 1.07 FLAGS AND SUPPORT ============
alter table tenants
  add column idle_logout_min        int check (idle_logout_min between 5 and 720), -- null = never
  add column pin_switching          boolean not null default false,
  add column checklist_dismissed_at timestamptz,
  add column booking_terms          text check (length(booking_terms) <= 3000),
  add column flags                  text[] not null default '{data_import,pin_switching}', -- features on for the salon (src/lib/plans.ts FLAGS); the platform turns them off
  add column support_access_until   timestamptz; -- the owner lets platform support open the salon until then

-- PINs: owner role only (no grant), read through `pool`. scrypt hash; locked for 15 minutes after 5 wrong tries.
create table member_pins (
  tenant_id    uuid not null,
  user_id      uuid not null,
  pin_hash     text not null,
  failed       int not null default 0,
  locked_until timestamptz,
  primary key (tenant_id, user_id),
  foreign key (tenant_id, user_id) references tenant_members(tenant_id, user_id) on delete cascade
);

-- ============ 1.03 TWO-FACTOR (TOTP) ============
-- Neon Auth has no two-factor plugin, so the app does it. Owner role only; the secret is AES-GCM encrypted by the app.
create table user_totp (
  user_id    uuid primary key references neon_auth."user"(id) on delete cascade,
  secret     text not null,
  enabled_at timestamptz, -- null = set up but not confirmed yet
  last_step  bigint not null default 0, -- the last 30-second step used; a code works once
  failed     int not null default 0,    -- wrong codes in a row; 5 locks it for 15 minutes
  locked_until timestamptz
);

-- ============ 1.82 HELP, 1.02 SIGNUP, 1.03 2FA POLICY ============
-- /signup is a page now, so no salon can have it as its booking link.
alter table tenants drop constraint tenants_slug_check, add constraint tenants_slug_check check (
  slug ~ '^[a-z0-9-]{3,40}$'
  and slug not in ('app','admin','login','invite','api','privacy','terms','reset-password','signup',
                   '_next','favicon.ico','robots.txt','sitemap.xml'));
alter table platform_settings
  add column help_url    text check (help_url ~ '^https://'),
  add column signup_open boolean not null default true,
  add column require_2fa boolean not null default true; -- owners and platform admins

-- ============ 1.06 PLANS AND LIMITS ============
-- Charging stays manual (platform_payments) until the payment gateway (1.50). A null limit = unlimited.
create table plans (
  id                 uuid primary key default gen_random_uuid(),
  name               text not null unique check (length(name) between 1 and 50),
  monthly_fee        numeric(10,2) not null default 0 check (monthly_fee >= 0),
  max_staff          int check (max_staff >= 1),
  max_bookings_month int check (max_bookings_month >= 1),
  sms_credits        int not null default 0 check (sms_credits >= 0),
  is_active          boolean not null default true,
  created_at         timestamptz not null default now()
);
alter table tenants add column plan_id uuid references plans(id) on delete set null;
alter table platform_settings add column default_plan_id uuid references plans(id) on delete set null; -- new salons start on it
grant select (id, name, monthly_fee, max_staff, max_bookings_month, sms_credits) on plans to app_user;

-- Limits are checked here so no path gets round them; the app shows the message (src/lib/plans.ts planLimit()).
create function plan_limit_staff() returns trigger
language plpgsql security definer set search_path = public as $$
declare lim int;
begin
  select p.max_staff into lim from tenants t join plans p on p.id = t.plan_id where t.id = new.tenant_id;
  if lim is not null and (select count(*) from staff where tenant_id = new.tenant_id and is_active) > lim then
    raise exception 'Your plan allows % active staff. Upgrade your plan, or make someone inactive first.', lim using errcode = 'PL001';
  end if;
  return null;
end $$;
create trigger staff_plan_limit after insert or update of is_active on staff for each row when (new.is_active)
  execute function plan_limit_staff();

create function plan_limit_bookings() returns trigger
language plpgsql security definer set search_path = public as $$
declare lim int;
begin
  select p.max_bookings_month into lim from tenants t join plans p on p.id = t.plan_id where t.id = new.tenant_id;
  if lim is not null and (select count(*) from appointments
                           where tenant_id = new.tenant_id and created_at >= date_trunc('month', now())) > lim then
    raise exception 'This salon has reached its plan''s % bookings this month.', lim using errcode = 'PL001';
  end if;
  return null;
end $$;
create trigger appointments_plan_limit after insert on appointments for each row execute function plan_limit_bookings();

-- ============ 1.81 SENSITIVE FIELDS ENCRYPTED AT REST ============
-- Health and free-text notes are pgp_sym_encrypt'ed with DATA_KEY, which only the app holds: withUser() and
-- transaction() put it in app.data_key for the transaction (src/lib/db.ts). Read with unseal(col), write with seal(text).
-- No key in the transaction = an error, never plaintext.
create function seal(s text) returns bytea language sql volatile as $$
  select case when s is null or s = '' then null else pgp_sym_encrypt(s, current_setting('app.data_key')) end
$$;
create function unseal(b bytea) returns text language sql stable as $$
  select pgp_sym_decrypt(b, current_setting('app.data_key'))
$$;

alter table customers drop constraint if exists customers_allergies_check, drop constraint if exists customers_sensitivities_check;
alter table client_formulas drop constraint if exists client_formulas_notes_check; -- lengths are checked by the app
drop trigger customers_audit on customers; -- recreated below; it names these columns
alter table customers
  alter column notes type bytea using seal(notes),
  alter column allergies type bytea using seal(allergies),
  alter column sensitivities type bytea using seal(sensitivities);
alter table client_formulas alter column notes type bytea using seal(notes);

-- Each encryption differs, so re-saving the same text would look like a change: keep the old bytes then.
create function keep_cipher() returns trigger language plpgsql as $$
begin
  if unseal(new.notes) is not distinct from unseal(old.notes) then new.notes := old.notes; end if;
  if unseal(new.allergies) is not distinct from unseal(old.allergies) then new.allergies := old.allergies; end if;
  if unseal(new.sensitivities) is not distinct from unseal(old.sensitivities) then new.sensitivities := old.sensitivities; end if;
  return new;
end $$;
create trigger customers_keep_cipher before update of notes, allergies, sensitivities on customers for each row
  when (new.anonymised_at is null) execute function keep_cipher();

-- The audit log records that an encrypted field changed, never its text.
create or replace function audit_customer() returns trigger
language plpgsql security definer set search_path = public as $$
declare o jsonb; n jsonb;
begin
  if old.anonymised_at is null and new.anonymised_at is not null then
    update audit_log set before = null, after = null where entity = 'customer' and entity_id = new.id;
    perform audit(new.tenant_id, 'customer.erased', 'customer', new.id, null, null, null);
  else
    select jsonb_object_agg(k, case when k in ('notes','sensitivities','allergies') then to_jsonb('(encrypted)'::text) else v end) into o
      from jsonb_each(to_jsonb(old)) e(k, v)
     where k in ('name','email','phone','notes','alerts','birthday','gender','source','tags','preferred_staff_id','drink','sensitivities','allergies')
       and v is distinct from to_jsonb(new) -> k;
    if o is null then return null; end if; -- only the photo changed
    select jsonb_object_agg(k, case when k in ('notes','sensitivities','allergies') then to_jsonb('(encrypted)'::text) else to_jsonb(new) -> k end)
      into n from jsonb_object_keys(o) k;
    perform audit(new.tenant_id, 'customer.updated', 'customer', new.id, null, o, n);
  end if;
  return null;
end $$;
create trigger customers_audit after update on customers for each row
  when ((old.name, old.email, old.phone, old.notes, old.alerts, old.anonymised_at, old.birthday, old.gender, old.source, old.tags,
         old.preferred_staff_id, old.drink, old.sensitivities, old.allergies)
        is distinct from (new.name, new.email, new.phone, new.notes, new.alerts, new.anonymised_at, new.birthday, new.gender, new.source, new.tags,
         new.preferred_staff_id, new.drink, new.sensitivities, new.allergies))
  execute function audit_customer();

-- 012's merge, with the notes joined as text and encrypted again.
create or replace function merge_customers(t uuid, keep uuid, dup uuid) returns text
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
    notes = seal(concat_ws(E'\n\n', unseal(k.notes), unseal(d.notes))),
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
