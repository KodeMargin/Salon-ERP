-- Profile tab: everyone has a photo (the staff profile's, shown on the booking page, for a member who has one; else the
-- membership's own), and a member with a staff profile edits its name, bio and phone. Staff rows are staff:manage's to
-- edit, so a member changes their own through these, which touch nothing else.
alter table tenant_members add column photo_url text;

-- url: an upload served by /api/logo (photos/...), or null to remove. Returns the photo it replaced, to delete.
create or replace function set_my_photo(t uuid, url text) returns text
language plpgsql security definer set search_path = public as $$
declare old text; s uuid := my_staff_id(t);
begin
  if url is not null and url !~ '^/api/logo\?key=photos%2F[0-9a-f-]{36}%2F[0-9a-f-]{36}\.(png|jpg|webp)$' then
    raise exception 'not an uploaded photo' using errcode = '22023';
  end if;
  if s is not null then
    select photo_url into old from staff where tenant_id = t and id = s;
    update staff set photo_url = url where tenant_id = t and id = s;
  else
    select photo_url into old from tenant_members where tenant_id = t and user_id = current_app_user();
    update tenant_members set photo_url = url where tenant_id = t and user_id = current_app_user();
  end if;
  return old;
end $$;

create or replace function set_my_profile(t uuid, n text, b text, p text) returns void
language sql security definer set search_path = public as $$
  update staff set name = n, bio = b, phone = p where tenant_id = t and id = my_staff_id(t)
$$;

grant execute on function set_my_photo(uuid, text), set_my_profile(uuid, text, text, text) to app_user;
