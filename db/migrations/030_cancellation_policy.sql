-- 1.28: opt-in `cancellation_policy` feature (depends on `bookings`) + `'fee'` kind on sale_lines for late-cancel / no-show fees.

alter table sale_lines drop constraint if exists sale_lines_kind_check;
alter table sale_lines add constraint sale_lines_kind_check check (kind in ('service','product','gift_card','fee'));

create or replace function sale_line_commission() returns trigger
language plpgsql security definer set search_path = public as $$
declare r commission_rules;
begin
  if new.staff_id is null or new.kind in ('gift_card', 'fee') then return new; end if;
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

alter table plans
  alter column features set default array[
    'bookings','online_booking','site_builder','cancellation_policy',
    'customers','customer_formulas','customer_self_update','customer_export',
    'pos','cash_drawer','gift_cards','discounts',
    'services','inventory','suppliers','staff','commission',
    'reports','audit_log',
    'email_notifications','text_messages',
    'data_import','data_export','pin_switching','idle_logout','support_access'
  ];

alter table tenants
  alter column flags set default array[
    'bookings','online_booking','site_builder','cancellation_policy',
    'customers','customer_formulas','customer_self_update','customer_export',
    'pos','cash_drawer','gift_cards','discounts',
    'services','inventory','suppliers','staff','commission',
    'reports','audit_log',
    'email_notifications','text_messages',
    'data_import','data_export','pin_switching','idle_logout','support_access'
  ];

-- Opt-in by default for new salons: entitled in `flags`, off in `disabled_features` until the salon turns it on.
alter table tenants
  alter column disabled_features set default array['cancellation_policy'];

update plans
   set features = array_append(features, 'cancellation_policy')
 where 'bookings' = any(features) and not ('cancellation_policy' = any(features));

update tenants
   set flags = array_append(flags, 'cancellation_policy')
 where 'bookings' = any(flags) and not ('cancellation_policy' = any(flags));

-- Existing salons that haven't configured a cancellation window or fees start with it off (opt-in).
update tenants
   set disabled_features = array_append(disabled_features, 'cancellation_policy')
 where cancel_window_hours is null
   and coalesce(late_cancel_fee, 0) = 0
   and coalesce(no_show_fee, 0) = 0
   and not ('cancellation_policy' = any(disabled_features));
