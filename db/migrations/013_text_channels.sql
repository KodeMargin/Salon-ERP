-- §9: how a salon wants text messages sent once providers are connected (sending comes later; docs/phase-1-todo.md §9).
alter table tenants
  add column text_channels text[] not null default '{}'
    check (text_channels <@ array['sms','whatsapp'] and cardinality(text_channels) <= 2), -- [first choice, fallback if not delivered]
  add column messaging_account text check (messaging_account in ('platform','own')); -- our service or the salon's own; null = not chosen
