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

## Future provider webhook
- `POST /api/webhooks/:provider` — only after provider integration exists. Verify signature before processing; enforce idempotency; do not trust arbitrary client-supplied status.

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
