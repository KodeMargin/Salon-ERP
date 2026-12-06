-- Customers fill in their own profile from a private link the salon sends them (WhatsApp, SMS, email or copied), instead
-- of the desk typing it in or a CSV round trip. Only the token's sha256 is stored, like booking manage links: creating a
-- new link replaces the old one, the link works once, and it expires 30 days after it was made (checked by the app).
alter table customers
  add column details_token_hash   text,
  add column details_requested_at timestamptz, -- when the current (or last) link was made
  add column details_submitted_at timestamptz; -- when the customer last sent the form
create unique index customers_details_token on customers(details_token_hash) where details_token_hash is not null;

-- Marketing consent ticked by the customer on that form.
alter table customer_consents drop constraint customer_consents_source_check;
alter table customer_consents add constraint customer_consents_source_check
  check (source in ('online_booking', 'desk', 'details_form'));

-- The bell tells the desk when a customer has sent the form (no personal data in the title, see 015).
alter table notifications drop constraint notifications_kind_check;
alter table notifications add constraint notifications_kind_check
  check (kind in ('low_stock', 'new_booking', 'time_off', 'failed_payment', 'customer_details'));
