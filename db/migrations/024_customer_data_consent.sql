-- Explicit consent timestamp recorded when a customer agrees to the salon storing their profile and health/allergy
-- details via the self-service details form (023).
alter table customers add column details_consent_at timestamptz;
