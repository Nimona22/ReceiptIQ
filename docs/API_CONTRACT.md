# API Contract (Proposed)

All routes are server-side. Validate request bodies with Zod. Return JSON with consistent error codes. Do not expose Supabase service-role or provider secrets.

## Merchant routes
- `POST /api/payment-requests` — authenticated merchant creates request.
- `GET /api/payment-requests` — list merchant's requests, paginated.
- `GET /api/payment-requests/:id` — merchant reads own request and submissions.
- `POST /api/payment-submissions/:id/review` — merchant manually confirms/rejects with reason. Manual confirmation must remain distinct from provider verification.
- `GET /api/transactions` — merchant's transactions, filtered/paginated.
- `GET /api/reports/summary` — deterministic SQL aggregates.

## Customer routes
- `GET /api/public/payment-requests/:publicCode` — minimal request details; rate limited.
- `POST /api/public/payment-requests/:publicCode/submissions` — submit reference and optional evidence. Rate limited; idempotency key recommended.

## Receipt routes
- `POST /api/receipts` — create receipt metadata and upload through signed private-storage URL.
- `POST /api/receipts/:id/extract` — optional OCR/AI suggestion; result is unconfirmed.
- `PATCH /api/receipts/:id` — owner confirms/corrects extracted fields.

## Sandbox webhook simulation

`POST /api/webhooks/sandbox` validates a test event without reading or changing a payment or financial record. It accepts only the sandbox provider, checks the HMAC-SHA256 `x-receiptiq-signature` over the exact raw body using the server-only `PAYMENT_PROVIDER_WEBHOOK_SECRET`, and validates a strict payload schema. No Supabase configuration or service-role client is required or used.

The payload requires `eventId`, `submissionId` (UUID), `amountMinor` (positive bounded integer), `currency` (3-letter code), and `settlementState` (`pending`, `settled`, `failed`, or `reversed`); `providerReference` is optional. Unknown fields are rejected. A sandbox `settled` value is test input, never confirmation that funds arrived.

A valid signed event returns HTTP 200 with:

```json
{
  "provider": "sandbox",
  "sandbox": true,
  "simulationOnly": true,
  "recordsChanged": false,
  "status": "simulated",
  "submissionId": "44444444-4444-4444-8444-444444444444",
  "eventId": "evt_sandbox_100",
  "message": "Sandbox simulation only. Signature and payload are valid. No payment or financial records were changed. This does not confirm provider settlement."
}
```

`submissionId` and `eventId` echo validated input. They do not assert that a submission exists or that an event was persisted. The simulator does not compare amounts/currencies with merchant records, call `verify_payment_submission_from_provider`, update either payment status, create a transaction, write an audit/event row, or return a persisted transaction ID. Repeated deliveries remain non-mutating simulations; no replay record is stored. The former verification response fields (`requestStatus`, `transactionId`, `idempotentReplay`) are intentionally absent.

Errors use the standard error envelope: unsupported provider 404, missing secret 503, invalid/missing signature 401, signed malformed JSON 400, and signed invalid payload 422. Responses are not cacheable.

## Future authorized provider integration

No live provider integration is connected. A future integration requires official provider documentation and authorization, separate production credentials, authenticated settlement confirmation, merchant/account and amount/currency checks, and tested idempotency. Sandbox credentials or events must never enter that financial write path.

## Status semantics
- `verified`: only provider-confirmed.
- `manually_confirmed`: human merchant review.
- `pending_review`: evidence submitted, no authoritative confirmation.
- `rejected`: reviewer reason required.

## Example submission body
```json
{
  "transactionReference": "TEST-REFERENCE-001",
  "submittedAmountMinor": 12500,
  "currency": "ETB",
  "evidenceObjectPath": null
}
```

## Example response
```json
{
  "id": "uuid",
  "status": "pending_review",
  "message": "Submission received and awaiting review."
}
```
