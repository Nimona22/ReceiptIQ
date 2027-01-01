-- Disable the historical provider-verification write path for application roles.
-- Preserve migration 0008, its SECURITY DEFINER function, and all existing data.
-- No live provider integration is authorized; sandbox events are simulation-only.
-- A future genuine provider integration requires a separately reviewed,
-- explicitly authorized, least-privilege grant in a new migration.

revoke execute on function public.verify_payment_submission_from_provider(
  text, text, uuid, bigint, text, text, text, text
) from public, anon, authenticated, service_role;

revoke all privileges on table public.provider_webhook_events
  from public, anon, authenticated, service_role;
