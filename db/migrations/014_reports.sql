-- Phase 1 §11 reports (1.70-1.78, docs/phase-1-todo.md): /app/reports and the dashboard figures.
-- A report adds up whole tables, so its permission reads them whatever else the role holds.

-- ============ PERMISSIONS (1.04) ============
-- reports:view: bookings and clients (dashboard, appointments and client reports).
-- reports:sales: money (sales, staff, stock, tax and day-end reports). Manager gets it: they already see every sale.
insert into permissions (name) values ('reports:sales');
insert into role_templates (role_name, permission) values ('Manager', 'reports:sales');
insert into role_permissions (tenant_id, role_id, permission)
select tenant_id, id, 'reports:sales' from roles where is_system and name = 'Manager' on conflict do nothing;
delete from role_permission_audit where permission = 'reports:sales'; -- the backfill isn't anyone's change

-- ============ READ POLICIES ============
do $$
declare t text;
begin
  foreach t in array array['bookings','appointments','customers'] loop
    execute format('create policy %I on %I for select using (has_perm(tenant_id, %L))', t || '_reports_read', t, 'reports:view');
  end loop;
  foreach t in array array['sales','sale_lines','payments','tips','refunds','cash_sessions','cash_movements','products','stock_movements'] loop
    execute format('create policy %I on %I for select using (has_perm(tenant_id, %L))', t || '_reports_read', t, 'reports:sales');
  end loop;
end $$;
