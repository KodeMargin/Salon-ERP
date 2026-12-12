-- Allow multiple customers in the same salon to share a phone number (e.g. family members / parent and child).
-- Replace the unique index with a regular partial index for fast lookups.
drop index if exists customers_tenant_phone;
create index customers_tenant_phone on customers(tenant_id, phone) where phone is not null;
