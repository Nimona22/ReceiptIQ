# Data Model (Initial)

All IDs are UUIDs. Use UTC timestamps. Monetary values must use integer minor units (e.g. cents) or NUMERIC with explicit currency; never floating point. For ETB, document the chosen minor-unit convention and currency precision.

## Tables
### profiles
- id UUID PK, references auth.users(id)
- display_name TEXT
- role TEXT constrained to `merchant`, `customer`, `admin`
- created_at, updated_at

### merchants
- id UUID PK
- owner_user_id UUID FK profiles
- display_name TEXT NOT NULL
- business_type TEXT nullable
- created_at, updated_at

### payment_requests
- id UUID PK
- merchant_id UUID FK merchants
- public_code TEXT unique, unguessable
- description TEXT
- amount_minor BIGINT NOT NULL CHECK > 0
- currency CHAR(3) NOT NULL
- status TEXT constrained to created/submitted/pending_review/verified/manually_confirmed/rejected/expired/cancelled
- expires_at TIMESTAMPTZ nullable
- created_by UUID
- created_at, updated_at

### payment_submissions
- id UUID PK
- payment_request_id UUID FK payment_requests
- customer_user_id UUID nullable FK profiles
- provider_name TEXT nullable
- transaction_reference TEXT nullable
- evidence_object_path TEXT nullable (private bucket)
- submitted_amount_minor BIGINT nullable
- currency CHAR(3) nullable
- status TEXT constrained to submitted/pending_review/verified/manually_confirmed/rejected
- review_reason TEXT nullable
- reviewed_by UUID nullable
- reviewed_at TIMESTAMPTZ nullable
- created_at, updated_at
- Add unique constraint for provider_name + transaction_reference when both are non-null, with provider-specific normalization considered.

### receipts
- id UUID PK
- merchant_id UUID nullable
- owner_user_id UUID
- storage_object_path TEXT NOT NULL
- merchant_label TEXT nullable
- receipt_date DATE nullable
- total_minor BIGINT nullable
- currency CHAR(3) nullable
- extraction_status TEXT constrained to not_started/processing/needs_review/confirmed/failed
- created_at, updated_at

### transactions
- id UUID PK
- merchant_id UUID nullable
- owner_user_id UUID
- payment_submission_id UUID nullable FK payment_submissions
- receipt_id UUID nullable FK receipts
- transaction_type TEXT constrained to income/expense
- description TEXT
- category TEXT nullable
- amount_minor BIGINT NOT NULL CHECK > 0
- currency CHAR(3) NOT NULL
- occurred_at TIMESTAMPTZ
- source TEXT constrained to manual/receipt/payment_provider
- created_at, updated_at

### audit_events
- id UUID PK
- actor_user_id UUID nullable
- merchant_id UUID nullable
- entity_type TEXT
- entity_id UUID
- action TEXT
- previous_state JSONB nullable
- new_state JSONB nullable
- reason TEXT nullable
- created_at TIMESTAMPTZ
- Append-only for application roles; do not permit client updates/deletes.

## Relationships and constraints
- Every merchant-owned row must be scoped to merchant_id.
- Add indexes on merchant_id, status, created_at, payment_request_id, and transaction_reference as appropriate.
- RLS must enforce merchant membership and customer access to their own submission/request.
- Public request lookup uses an unguessable code and returns only minimum payment instructions; never expose evidence or other customers' data.
- Status changes must be performed by server-side domain functions and accompanied by audit_events in one database transaction.
- Use explicit currency on every monetary record.
- No bank credentials or OTP fields exist in this schema.
