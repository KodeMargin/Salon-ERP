-- Customizable booking page: theme, tagline, cover and gallery photos, and the order and visibility of the page's
-- sections. Shape and defaults live in src/lib/site.ts (readSite); '{}' means today's default page.
-- Written with settings:update through the existing tenants_update policy.
alter table tenants add column site jsonb not null default '{}'
  check (jsonb_typeof(site) = 'object' and pg_column_size(site) < 32768);
