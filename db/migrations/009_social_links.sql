-- Social links beside instagram: shown on the public salon page, edited in Settings → Profile.
-- facebook: page name or profile.php?id=…; tiktok: handle without @; website: full http(s) URL.
alter table tenants
  add column facebook text check (char_length(facebook) <= 100),
  add column tiktok   text check (char_length(tiktok) <= 30),
  add column website  text check (char_length(website) <= 300 and website ~ '^https?://');
