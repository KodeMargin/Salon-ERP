-- Years of experience on a staff profile: set by the member on Profile, or by a manager; shown on the booking page.
alter table staff add column experience_years smallint check (experience_years between 0 and 70);

drop function set_my_profile(uuid, text, text, text);
create function set_my_profile(t uuid, n text, b text, p text, y smallint) returns void
language sql security definer set search_path = public as $$
  update staff set name = n, bio = b, phone = p, experience_years = y where tenant_id = t and id = my_staff_id(t)
$$;
grant execute on function set_my_profile(uuid, text, text, text, smallint) to app_user;
