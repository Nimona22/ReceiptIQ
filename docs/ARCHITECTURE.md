# System Architecture

## Baseline
- Next.js App Router + TypeScript (strict).
- Vercel for frontend and request-driven server functions.
- Supabase Auth, PostgreSQL and private Storage.
- Zod for input validation.
- Browser OCR (Tesseract.js) is an optional assistive path; evaluate on local receipt samples before committing.
- Optional AI adapter using an OpenAI-compatible endpoint (e.g. the user's available gateway) or local Ollama during development.
- Payment-provider integration is a separate adapter and is not assumed to exist.

## Logical components
1. Web UI: merchant workspace and customer payment-request page.
2. Server actions/route handlers: authenticated business operations.
3. Domain services: payment request lifecycle, evidence intake, receipt management, reporting.
4. Supabase: identity, relational records, private files, RLS.
5. OCR adapter: image-to-text suggestions; can fail without blocking manual entry.
6. AI adapter: optional structured extraction/categorization/explanations; timeout/fallback; never authorizes payment state.
7. Payment adapter: provider-specific API/webhook verification, enabled only after credentials, documentation, approval and signature validation are available.

## Critical flows
### Payment submission
Merchant creates request → customer submits reference/evidence → server validates and stores submission → status is pending_review → merchant reviews or provider adapter verifies → audit event records transition.

### Provider verification (future)
Provider webhook/API response → verify signature/authenticity server-side → validate merchant/account, amount, currency, reference, settlement state and idempotency → atomically update payment and insert audit event. A screenshot or AI result cannot enter this path.

### Receipt processing
Upload to private storage → optional browser OCR → optional AI suggestion → schema validation and arithmetic checks → user correction/confirmation → persist structured receipt/transaction.

### Reporting
SQL aggregates persisted records. AI may explain returned aggregates but cannot invent or replace them.

## Availability and failure design
- AI unavailable/quota exceeded: continue without AI; show manual entry.
- OCR unavailable/poor confidence: manual entry.
- Provider unavailable: remain pending; never show verified.
- Database unavailable: show save failure; do not claim persistence. Retry only with idempotency.
- Upload failure: preserve form state where possible and allow retry.
- All external calls use timeouts, bounded retries, and safe error messages.

## Deployment shape
Vercel hosts the web application and server-side request handlers. Supabase is managed data/auth/storage. No always-on custom backend is required for the MVP. Local Ollama is development-only unless separately hosted and secured. Browser OCR can avoid a dedicated OCR server but consumes the user's device resources.

## Scalability caveats
Free tiers may sleep, pause, rate-limit, or change quotas. Do not promise production uptime based on free services. Keep provider-specific integrations behind interfaces so they can be replaced.
