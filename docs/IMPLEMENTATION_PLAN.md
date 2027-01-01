# Implementation Plan

## Milestone 0 — Repository foundation
- [x] Product and engineering documentation
- [x] Initial Next.js TypeScript scaffold
- [x] Initial database schema draft
- [x] Merchant dashboard and browser demo workflow
- [x] Payment-request creation and shareable customer demo page
- [x] Pending-review queue with manual confirm/reject
- [x] Install dependencies and run typecheck/lint/build
- [ ] Review and apply database migration in a disposable Supabase project
- [ ] Add tested RLS policies before exposing financial data

## Milestone 1 — Supabase persistence and authentication

### Phase 1A — Auth and merchant workspace foundation
- [x] Supabase browser/server clients using current `@supabase/ssr` guidance
- [x] Email/password sign-in/sign-up, sign-out, confirmation callback and protected `/workspace`
- [x] Self-service profile creation with immutable account role
- [x] Merchant onboarding and ownership model (server-derived owner, RLS enforced)
- [x] RLS policies tested for cross-user isolation with real-PostgreSQL PGlite tests (also verify in a disposable Supabase project)
- [ ] Apply migrations to a disposable Supabase project and smoke-test Auth, SSR cookies, PostgREST column grants, and managed RLS
- [x] Replace browser-local demo store with database persistence (wired to Phase 1B APIs when Supabase is configured; demo fallback remains only when unconfigured)
- [x] Add durable audit events and full server-side workflow validation (atomic RPCs in `0004`, Zod-validated API routes, PGlite-tested; verify on a live/disposable Supabase project)

## Milestone 2 — Harden payment request and evidence workflow
- [x] Persist customer submissions
- [x] Add private evidence storage and signed uploads (`0005` bucket, server-only signed upload/view URL APIs, customer upload form and merchant viewer)
- [x] Add rate limits, idempotency and duplicate-reference controls (`Idempotency-Key` header + partial unique index + RPC retry handling + sliding-window rate limits)
- [x] Keep manual confirmation distinct from provider verification
- [x] Review history filtering across `pending_review`, `manually_confirmed`, `rejected`, and `all`
- [ ] Add dispute handling and shared multi-instance rate-limit store before production

## Milestone 3 — Receipts and transactions
- [x] Receipt list/detail/edit (`0006` RLS + private `receipt-uploads` bucket + `/receipts` UI with on-demand signed preview and field confirmation)
- [x] Manual transaction entry (`POST /api/transactions` RPC + `/transactions` UI form)
- [x] Deterministic summaries and filtering (`GET /api/reports/summary` + `GET /api/transactions` filters by type, source, search, and date range)
- [x] Integer minor-unit money handling
- [ ] OCR benchmark using consented, redacted local samples

## Milestone 4 — Optional OCR/AI assistance
- [ ] Benchmark Tesseract.js on real-format but redacted sample receipts
- [x] Add extraction result schema and confidence/review UI (strict Zod schema + `needs_review` unconfirmed warning banner in `/receipts`)
- [x] Add optional AI provider adapter behind a server-only interface (`src/lib/receipts/extractor.ts` OpenAI-compatible `/chat/completions`)
- [x] Timeouts, quotas, schema validation and no-AI fallback (`15s` `AbortController`, 10 req/min rate limit, `503` unconfigured fallback, `422` PDF/invalid fallback, `'failed'` preservation)
- [x] Never allow model output to mark a payment verified (`record_receipt_extraction_result` strictly rejects `'confirmed'` and never writes `transactions`)

## Milestone 5 — Provider integration (only if authorized)
- Select provider based on official API documentation and merchant approval
- Validate signature/authentication, amount, currency, recipient and settlement state
- Idempotent webhook processing and audit trail
- Sandbox tests before production enablement

## CI Phase 1.5 — Quality, security and financial reliability

- [x] Repair Node test compilation while retaining the server-only runtime guard
- [x] Add core-library coverage reports, initial floors and changed-line coverage enforcement
- [x] Enforce formatting, zero lint warnings, complexity and unused/duplicate-code checks
- [x] Add private configuration, safe error and quality-gate regression tests
- [x] Require full dependency audit, workflow policy and actionlint checks in validate
- [x] Test migration upgrades with existing fictional records
- [x] Add a disposable PostgreSQL test for simultaneous submissions and merchant reviews
- [ ] Reach 95% payment branch coverage and reduce duplication to at most 5%
- [ ] Phase 2: browser journeys, accessibility, visual regression and performance budgets

## Submission priority
Demonstrate request creation, customer reference submission, merchant review, manual confirmation, and deterministic income totals. Clearly disclose that the browser demo uses localStorage and automatic bank verification is not connected.
