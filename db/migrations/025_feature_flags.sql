-- System-wide feature toggles: 3-layer governance (platform global kill-switch, plan & per-salon entitlements,
-- and salon self-service opt-outs via the `features:manage` permission). Catalog: src/lib/features.ts.

-- ============ PERMISSION ============
-- Owner only by default (the Owner role holds every permission); owners can delegate it to other roles.
insert into permissions (name) values ('features:manage');

-- ============ SCHEMA ============
alter table platform_settings
  add column disabled_features text[] not null default '{}';

alter table plans
  add column features text[] not null default array[
    'bookings','online_booking','site_builder',
    'customers','customer_formulas','customer_self_update','customer_export',
    'pos','cash_drawer','gift_cards','discounts',
    'services','inventory','staff','commission',
    'reports','audit_log',
    'email_notifications','text_messages',
    'data_import','data_export','pin_switching','idle_logout','support_access'
  ];

alter table tenants
  add column disabled_features text[] not null default '{}';

alter table tenants
  alter column flags set default array[
    'bookings','online_booking','site_builder',
    'customers','customer_formulas','customer_self_update','customer_export',
    'pos','cash_drawer','gift_cards','discounts',
    'services','inventory','staff','commission',
    'reports','audit_log',
    'email_notifications','text_messages',
    'data_import','data_export','pin_switching','idle_logout','support_access'
  ];

-- Backfill existing salons with all newly-toggleable features while preserving their existing data_import & pin_switching choices.
update tenants
   set flags = array(
     select f from unnest(array[
       'bookings','online_booking','site_builder',
       'customers','customer_formulas','customer_self_update','customer_export',
       'pos','cash_drawer','gift_cards','discounts',
       'services','inventory','staff','commission',
       'reports','audit_log',
       'email_notifications','text_messages',
       'data_import','data_export','pin_switching','idle_logout','support_access'
     ]) f
      where f not in ('data_import', 'pin_switching') or f = any(tenants.flags)
   );

-- ============ RLS & COLUMN GUARDS ON TENANTS ============
drop policy tenants_update on tenants;
create policy tenants_update on tenants for update
  using (has_perm(id, 'settings:update') or has_perm(id, 'features:manage'))
  with check (has_perm(id, 'settings:update') or has_perm(id, 'features:manage'));

-- Enforce column-level permissions for app_user on tenants:
--   - `flags` is platform-only (never writable by app_user, even Owner).
--   - `disabled_features` requires `features:manage`.
--   - all other settings columns require `settings:update`.
create function guard_tenants_update() returns trigger
language plpgsql as $$
begin
  if current_user = 'app_user' then
    if new.flags is distinct from old.flags then
      raise exception 'Only platform admins can change salon entitlements.' using errcode = '42501';
    end if;
    if new.disabled_features is distinct from old.disabled_features and not has_perm(new.id, 'features:manage') then
      raise exception 'Missing features:manage permission.' using errcode = '42501';
    end if;
    if (to_jsonb(new) - 'disabled_features' - 'updated_at') is distinct from (to_jsonb(old) - 'disabled_features' - 'updated_at')
       and not has_perm(new.id, 'settings:update') then
      raise exception 'Missing settings:update permission.' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
create trigger tenants_guard_update before update on tenants
  for each row execute function guard_tenants_update();

-- ============ AUDIT LOGGING FOR SALON FEATURE CHANGES ============
create function audit_tenant_features() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform audit(new.id, 'tenant.features_changed', 'tenant', new.id, null,
                jsonb_build_object('disabled_features', old.disabled_features),
                jsonb_build_object('disabled_features', new.disabled_features));
  return null;
end $$;
create trigger tenants_audit_features after update of disabled_features on tenants
  for each row when (old.disabled_features is distinct from new.disabled_features)
  execute function audit_tenant_features();
