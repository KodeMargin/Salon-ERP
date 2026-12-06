-- A member with a staff profile picks the services they do: once on their first login (the app asks until
-- services_chosen_at is set), and again whenever they like from My time. Managers still set anyone's (staff:manage).
alter table staff add column services_chosen_at timestamptz;

create policy staff_services_own on staff_services for all
  using (staff_id = my_staff_id(tenant_id)) with check (staff_id = my_staff_id(tenant_id));

-- Staff rows are staff:manage's to edit, so the one column a member sets on their own profile goes through this.
create or replace function mark_services_chosen(t uuid) returns void language sql security definer set search_path = public as $$
  update staff set services_chosen_at = now() where tenant_id = t and id = my_staff_id(t)
$$;
grant execute on function mark_services_chosen(uuid) to app_user;
