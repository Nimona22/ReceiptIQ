# Implementation Plan

## Milestone 0 — Repository foundation
- [x] Product and engineering documentation
- [x] Initial Next.js TypeScript scaffold
- [x] Initial database schema draft
- [ ] Install dependencies and run typecheck/lint/build
- [ ] Review and apply migration in a disposable Supabase project
- [ ] Add RLS policies and automated authorization tests before exposing data

## Milestone 1 — Authentication and merchant workspace
- Supabase browser/server clients
- Sign-in/sign-up and profile creation
- Merchant onboarding and ownership model
- Protected merchant routes
- RLS policies tested for cross-tenant isolation

## Milestone 2 — Payment request and evidence workflow
- Merchant creates request
- Public request page with unguessable code
- Customer submits transaction reference/evidence
- Pending-review queue
- Manual confirm/reject with reason and audit event
- Idempotent submission handling and duplicate-reference policy

## Milestone 3 — Receipts and transactions
- Private storage bucket and signed uploads
- Receipt list/detail/edit
- Manual transaction entry
- Deterministic summaries and filtering
- Integer minor-unit money handling

## Milestone 4 — OCR and optional AI
- Benchmark Tesseract.js on consented, redacted local samples
- Add extraction result schema and confidence/review UI
- Add provider adapter behind server-only interface
- Timeouts, quota handling, schema validation and no-AI fallback
- Never allow model output to mark a payment verified

## Milestone 5 — Provider integration (only if authorized)
- Select provider based on available official API documentation and approval
- Validate signature/authentication, amount, currency, recipient, settlement state
- Idempotent webhook processing and audit trail
- Sandbox tests before production enablement

## Submission priority
For a short university deadline, prioritize a reliable demonstration of request creation, evidence submission, merchant review, receipt records and deterministic summaries. Clearly disclose that automatic bank verification is not connected.
