-- Service-role application-data lockdown (additive follow-up to 0009).
-- The admin client is used only for Storage signing/downloads. Application
-- queries and workflows use the existing anon/authenticated grants and RLS.
-- Do not change Storage ACLs, schema usage, memberships, BYPASSRLS, ownership,
-- or the existing function implementations. A genuine provider integration
-- requires a separately reviewed, explicitly authorized privilege grant.

-- ALL includes TRUNCATE, REFERENCES, TRIGGER and PostgreSQL 17 MAINTAIN,
-- as well as SELECT/INSERT/UPDATE/DELETE. BYPASSRLS does not bypass ACLs.
revoke all privileges on table
  public.profiles,
  public.merchants,
  public.payment_requests,
  public.payment_submissions,
  public.receipts,
  public.transactions,
  public.audit_events,
  public.provider_webhook_events
from public, service_role;

revoke all privileges on function
  public.get_public_payment_request(text),
  public.submit_payment_reference(text, text, text, bigint, text, text, text),
  public.review_payment_submission(uuid, text, text),
  public.create_manual_transaction(text, text, bigint, text, text, timestamptz),
  public.confirm_receipt_fields(uuid, text, date, bigint, text),
  public.record_receipt_extraction_result(uuid, text, text, date, bigint, text),
  public.verify_payment_submission_from_provider(text, text, uuid, bigint, text, text, text, text)
from public, service_role;

-- Remove automatic grants on future postgres-created public objects while
-- retaining intended anon/authenticated defaults and Storage-owner defaults.
alter default privileges for role postgres in schema public
  revoke all privileges on tables from public, service_role;
alter default privileges for role postgres in schema public
  revoke all privileges on sequences from public, service_role;
alter default privileges for role postgres in schema public
  revoke all privileges on functions from public, service_role;

-- Essential: a schema-scoped REVOKE cannot cancel the global PostgreSQL
-- default EXECUTE grant to PUBLIC. This intentionally changes the default
-- for new postgres-owned functions in every schema, not existing functions.
alter default privileges for role postgres
  revoke execute on functions from public;
