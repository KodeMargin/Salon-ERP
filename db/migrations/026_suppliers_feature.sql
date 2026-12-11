-- Separate `suppliers` from `inventory` as its own toggleable system feature (depends on `inventory`).

alter table plans
  alter column features set default array[
    'bookings','online_booking','site_builder',
    'customers','customer_formulas','customer_self_update','customer_export',
    'pos','cash_drawer','gift_cards','discounts',
    'services','inventory','suppliers','staff','commission',
    'reports','audit_log',
    'email_notifications','text_messages',
    'data_import','data_export','pin_switching','idle_logout','support_access'
  ];

alter table tenants
  alter column flags set default array[
    'bookings','online_booking','site_builder',
    'customers','customer_formulas','customer_self_update','customer_export',
    'pos','cash_drawer','gift_cards','discounts',
    'services','inventory','suppliers','staff','commission',
    'reports','audit_log',
    'email_notifications','text_messages',
    'data_import','data_export','pin_switching','idle_logout','support_access'
  ];

-- Backfill plans and salons that currently have `inventory` so they keep `suppliers` enabled by default.
update plans
   set features = array_append(features, 'suppliers')
 where 'inventory' = any(features) and not ('suppliers' = any(features));

update tenants
   set flags = array_append(flags, 'suppliers')
 where 'inventory' = any(flags) and not ('suppliers' = any(flags));
