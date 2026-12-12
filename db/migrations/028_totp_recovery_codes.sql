-- One-time backup/recovery codes for 2FA (stored as SHA-256 hex hashes of normalized XXXX-XXXX codes).
alter table user_totp
  add column if not exists recovery_codes text[] not null default '{}';
