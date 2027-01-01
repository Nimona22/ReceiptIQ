# Instructions for AI coding agents

Read these files before changing code:
1. `README.md`
2. `docs/PRODUCT.md`
3. `docs/ARCHITECTURE.md`
4. `docs/DATA_MODEL.md`
5. `docs/API_CONTRACT.md`
6. `docs/SECURITY.md`
7. `docs/DECISIONS.md`
8. `docs/DEMO_MODE.md`
9. `docs/IMPLEMENTATION_PLAN.md`

## Non-negotiable product rules
- A screenshot, receipt image, OCR result, or AI response is **not** proof that a payment settled.
- Only an authenticated, authorized payment-provider confirmation may set a payment to `verified`.
- Until a provider integration is implemented and tested, evidence submissions remain `pending_review`; manual decisions must be labelled `manually_confirmed`, never represented as bank-verified.
- AI is optional and non-authoritative. It may extract or suggest; deterministic code and human review decide what is stored.
- Never let an LLM calculate authoritative financial totals. Query and calculate from PostgreSQL.
- Never request or store bank passwords, PINs, OTPs, card details, or mobile-banking credentials.
- Never expose service-role keys, AI keys, or provider secrets to browser code.

## Engineering rules
- Treat the current localStorage-backed interface as a demo only; it is not shared across devices and is not authenticated.
- Preserve the distinction between `verified` (trusted provider) and `manually_confirmed` (human assertion).
- Use TypeScript strict mode.
- Validate all external input at server boundaries (e.g. Zod).
- Use database constraints, transactions, and Supabase Row Level Security; do not rely on UI-only authorization.
- Scope every merchant-owned record by `merchant_id`.
- Make payment callbacks/webhooks idempotent and verify provider signatures.
- Store timestamps in UTC; render local time in the UI.
- Keep status transitions explicit and auditable.
- Handle provider/OCR/AI outages with safe pending states and manual fallback.
- Add tests for money arithmetic, authorization, duplicate submissions, and status transitions.
- Do not invent a bank API integration. If credentials/docs are unavailable, build a clearly labelled sandbox/manual workflow.
- Do not commit secrets or real customer receipt data.

## Working style
- Prefer small, reviewable changes.
- Explain assumptions and unresolved integration requirements.
- Update docs and tests when contracts or schema change.
- Do not claim deployment, verification, or provider connectivity unless actually tested.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
