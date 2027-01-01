# Security and Privacy Baseline

## Sensitive data
Receipt and payment evidence may contain names, phone numbers, balances, transaction IDs and purchase details. Treat uploaded files and extracted text as sensitive personal/financial data.

## Mandatory controls
- Never request or store mobile-banking passwords, PINs, OTPs, card numbers or login credentials.
- Store receipt/evidence files in private Supabase buckets; use short-lived signed URLs.
- Restrict file types and sizes; inspect MIME type and extension; consider malware scanning before production.
- Enforce Supabase RLS on every user-facing table. Test cross-merchant and cross-user access.
- Keep service-role, AI and provider keys server-side only.
- Use least-privilege provider credentials and rotate secrets if exposed.
- Rate-limit public request lookup and evidence submission.
- Use unguessable public request codes; avoid sequential IDs.
- Verify webhook signatures and timestamps; use idempotency keys and replay protection.
- Audit manual review actions and sensitive status transitions.
- Sandbox webhook events are simulation-only, including events claiming `settled`. Validate their provider, raw-body HMAC-SHA256 signature, and strict schema without initializing a service-role client, calling a financial RPC, or writing payment, transaction, audit, or webhook-event records.
- Minimize retention and provide a deletion/export policy appropriate to the launch jurisdiction.
- Redact secrets and personal data from logs.
- Use HTTPS in deployment.

## AI-specific controls
- AI output is untrusted input. Validate against a strict schema.
- AI cannot set payment status, approve settlement, or authoritatively calculate balances.
- Do not send real receipt/evidence content to a third-party free AI endpoint until provider privacy, retention, training, location and contractual terms are reviewed.
- Prefer synthetic or redacted samples for model experiments.
- Apply timeouts, output-size limits and safe fallbacks.

## Threats to test
- Forged or replayed screenshots.
- Duplicate transaction references.
- Customer submitting evidence against another merchant's request.
- Merchant A accessing Merchant B's records.
- Public-code enumeration.
- Malicious file uploads.
- Prompt injection embedded in receipt text.
- Webhook spoofing/replay.
- Double submission due to retries.
- A correctly signed sandbox event or replay attempting to change real payment statuses, create provider income, or record provider-verification audits.

## Historical provider RPC and existing records

Migration `0008_provider_webhook_verification.sql` is historical and unchanged. Additive migration `0009_lock_down_provider_verification.sql` revokes `EXECUTE` on the complete `public.verify_payment_submission_from_provider(text, text, uuid, bigint, text, text, text, text)` signature from `PUBLIC`, `anon`, `authenticated`, and `service_role`. It also revokes all direct table privileges on `public.provider_webhook_events` from those same roles. The function's ownership, `SECURITY DEFINER` setting, and financial implementation are preserved; no function, table, or existing record is dropped or rewritten.

After 0009, application roles cannot call the historical RPC or directly select, insert, update, delete, truncate, reference, or attach triggers to its event table. `service_role` bypassing RLS does not bypass these privilege checks. The sandbox endpoint and service remain simulation-only, have no database-client dependency, and never invoke this RPC. Manual review and manual transaction workflows retain their existing privileges.

A future genuine provider integration must receive a separately reviewed, explicitly authorized privilege grant in a new migration, with least-privilege credentials and tested provider authentication, settlement checks, and idempotency. Do not restore these privileges merely to enable sandbox testing. Database owners and superusers retain their administrative authority and must not be used as application credentials.

These restrictions take effect only in databases where 0009 has been applied. Deploying application code alone does not revoke existing database grants. Local migration/security tests use isolated PGlite databases; they do not apply migrations to hosted Supabase or change production data.

Previously created sandbox `verified` statuses, `payment_provider` transactions, and provider-verification audit rows may require an authorized investigation and correction. This fix does not reclassify or delete existing records. A transaction source label alone is not proof of provider settlement; the UI presents provider-source totals as recorded data and reserves actual verification for an authorized live integration.

## Service-role application privileges

The additive follow-up to 0009 is `20270101123309_service_role_least_privilege.sql`, generated with `supabase migration new service_role_least_privilege`. It revokes all privileges from `PUBLIC` and `service_role` on the eight application tables (`profiles`, `merchants`, `payment_requests`, `payment_submissions`, `receipts`, `transactions`, `audit_events`, `provider_webhook_events`) and execution of the seven application functions (`get_public_payment_request`, the seven-argument `submit_payment_reference`, `review_payment_submission`, `create_manual_transaction`, `confirm_receipt_fields`, `record_receipt_extraction_result`, `verify_payment_submission_from_provider`). Full function signatures are specified in the migration. Table revocation includes `TRUNCATE`, `REFERENCES`, `TRIGGER`, and PostgreSQL 17 `MAINTAIN`, as well as row operations.

It removes future `postgres`-created public table, sequence, and function defaults for `PUBLIC` and `service_role`. It also revokes the **global** default function `EXECUTE` grant to `PUBLIC` for `postgres`; a per-schema revoke cannot subtract a global grant. The global change affects new `postgres`-owned functions in every schema. Existing functions outside the seven named application functions are not changed. Future migrations must explicitly authorize any required function execution.

Storage ACLs, schema usage, role memberships, `BYPASSRLS`, function ownership and implementations, and intended `anon`/`authenticated` grants and defaults are preserved. The service role still has its administrative Storage permissions. The admin-client audit traced all five consumers through the evidence and receipt services: they use `.storage` only for signed upload/view URLs and downloads. Application-table queries and workflow RPCs use separate public or authenticated clients. New application-data admin callsites require a new security review rather than an automatic privilege restoration.

PGlite tests reproduce broad Supabase defaults, including service-role `Dxtm` privileges and global `PUBLIC` function execution. They assert effective privileges before/after the migration, unchanged client/Storage ACLs, ownership, memberships and schema access, future-object defaults, and working private Storage and client workflows. The installed PGlite engine reports PostgreSQL 19; `MAINTAIN` (introduced in PostgreSQL 17) is exercised explicitly, not skipped. These tests do not replace an authorized migration rollout or validation against the actual hosted ACLs. Existing hosted grants remain unchanged until the migration is applied separately.
