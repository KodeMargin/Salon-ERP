-- Allow anyone with customers:update to add/import customers directly without requiring bookings:create.
drop policy if exists customers_insert on customers;
create policy customers_insert on customers for insert
  with check (
    has_perm(tenant_id, 'customers:update')
    or has_perm(tenant_id, 'bookings:create')
    or has_perm(tenant_id, 'sales:create')
  );
