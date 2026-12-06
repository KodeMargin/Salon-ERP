-- The till takes a walk-in's name and phone (POS checkout) and finds them again by phone, so whoever checks out
-- (sales:create) can create and look up customers, and whoever sees sales (sales:view) sees who they were for.
drop policy customers_read on customers;
create policy customers_read on customers for select using (
  has_perm(tenant_id, 'customers:view') or has_perm(tenant_id, 'bookings:view') or has_perm(tenant_id, 'bookings:create')
  or has_perm(tenant_id, 'sales:create') or has_perm(tenant_id, 'sales:view')
  or (has_perm(tenant_id, 'my-bookings:view') and exists (
        select 1 from bookings b where b.tenant_id = customers.tenant_id and b.customer_id = customers.id
                                   and b.staff_id = my_staff_id(customers.tenant_id))));
drop policy customers_insert on customers;
create policy customers_insert on customers for insert
  with check (has_perm(tenant_id, 'bookings:create') or has_perm(tenant_id, 'sales:create'));
