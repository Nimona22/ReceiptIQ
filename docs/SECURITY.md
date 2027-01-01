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

Migration `0008_provider_webhook_verification.sql` is historical and unchanged. Its `verify_payment_submission_from_provider` RPC remains executable by `service_role` and can still accept a sandbox provider name when invoked directly. The sandbox endpoint and service have no database-client dependency and never invoke it. Do not treat that historical RPC as an enabled live integration. Database hardening requires a separately reviewed forward migration; no migration or hosted database change is part of the sandbox application fix.

Previously created sandbox `verified` statuses, `payment_provider` transactions, and provider-verification audit rows may require an authorized investigation and correction. This fix does not reclassify or delete existing records. A transaction source label alone is not proof of provider settlement; the UI presents provider-source totals as recorded data and reserves actual verification for an authorized live integration.
