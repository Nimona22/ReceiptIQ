# ReceiptIQ

**Verify. Organize. Understand.**

ReceiptIQ is a receipt and transaction management platform for individuals and small businesses. The first working prototype targets campus merchants: create payment requests, accept customer-submitted transaction references, review submissions, and keep a simple transaction record.

> **Trust boundary:** a screenshot or uploaded receipt is not proof that money arrived. A payment may be labelled **Verified** only after confirmation from an authorized payment-provider source. The current browser demo supports **Pending review** and **Manually confirmed** states only; it is not connected to a bank.

## What's implemented

### Account, merchant workspace, payments, receipts, and transactions (Supabase)
- Email/password sign-up, sign-in, sign-out and email-confirmation callback using cookie-based Supabase SSR sessions.
- Session refresh in Next.js middleware and a protected `/workspace` area.
- Self-service profile (display name only; account role is not client-writable, so users cannot promote themselves to `merchant` or `admin`).
- Merchant workspace onboarding and updates. Ownership (`owner_user_id`) is derived server-side from the verified account and enforced by RLS; onboarding handles duplicate submissions.
- Payment requests, customer submissions (with optional private evidence upload and `Idempotency-Key` retries), and manual merchant review queue (`manually_confirmed` vs provider `verified`) backed by atomic RPCs and `audit_events`.
- Private receipt archive (`/receipts`) with optional server-only AI field suggestions (`needs_review`, never auto-confirmed), manual confirmation/editing, and deterministic integer minor-unit transactions ledger (`/transactions`).
- Real-PostgreSQL tested RLS policies and RPC invariants via PGlite.

### Browser demo (fallback when Supabase is not configured)
- Merchant dashboard with sample payment activity.
- Create ETB payment requests with expiry.
- Customer-facing payment request page.
- Submit provider name, transaction reference and amount.
- Detect duplicate references within the local demo data.
- Merchant review queue with manual confirm/reject and rejection reason.
- Record demo income after manual confirmation.
- Store demo activity in browser localStorage.

The Supabase account/workspace is **separate** from the browser demo. Signing in does not persist or move demo payment requests, submissions or review data into Supabase.

See [docs/DEMO_MODE.md](docs/DEMO_MODE.md) for the demo workflow and limitations.

## Current limitations

- When Supabase is not configured, payment requests, customer submissions, review queue records and demo income stay in browser localStorage only (not shared between devices or protected by Supabase auth/RLS).
- Private evidence/receipt storage signed URLs require `SUPABASE_SECRET_KEY` (server-only). Optional AI receipt suggestions require `AI_BASE_URL`, `AI_API_KEY`, and `AI_MODEL` (server-only); the app degrades safely to manual entry without them.
- No bank/payment-provider integration is connected.
- No automatic payment verification is performed.
- `POST /api/webhooks/sandbox` is a non-mutating simulation. It validates a sandbox signature and payload, returns `simulationOnly: true` and `recordsChanged: false`, and never verifies payments or creates financial/audit records. It needs only the server-side `PAYMENT_PROVIDER_WEBHOOK_SECRET`, not a Supabase service-role key. See the [API contract](docs/API_CONTRACT.md#sandbox-webhook-simulation) and [database privilege policy](docs/SECURITY.md#historical-provider-rpc-and-existing-records).
- Additive migration `0009_lock_down_provider_verification.sql` disables application-role access to the historical provider-verification RPC and its event table, including access by `service_role`. A future genuine provider integration requires a separately reviewed, explicitly authorized privilege grant. Existing databases retain their previous grants until 0009 is applied through an approved deployment.
- Follow-up migration `20270101123309_service_role_least_privilege.sql` removes service-role access to all eight application tables and seven workflow functions, and removes automatic grants on future `postgres`-created public objects, including global `PUBLIC` function execution. Storage permissions and intended `anon`/`authenticated` workflows remain intact. See the [service-role privilege policy](docs/SECURITY.md#service-role-application-privileges). Hosted grants change only through a separately authorized migration rollout.
- Do not enter real customer or banking information.

The demo is intended to validate the merchant workflow and support a university presentation, not to process real payments.

## Product and engineering docs

Read [AGENTS.md](AGENTS.md) and these documents before implementing changes:

- [Product requirements](docs/PRODUCT.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Data model](docs/DATA_MODEL.md)
- [API contract](docs/API_CONTRACT.md)
- [Security baseline](docs/SECURITY.md)
- [Implementation plan](docs/IMPLEMENTATION_PLAN.md)
- [Open questions](docs/OPEN_QUESTIONS.md)
- [Demo script](docs/DEMO_SCRIPT.md)
- [Design system](docs/DESIGN_SYSTEM.md) — palette, typography, components, status labels, accessibility baseline.

## Run locally

Requirements: Node.js 22 LTS and npm.

1. Clone the repository.
2. Install dependencies: `npm install`.
3. Copy `.env.example` to `.env.local` and set the public Supabase project settings:
   - `NEXT_PUBLIC_SUPABASE_URL` — your Supabase project URL.
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` — the **publishable** key only. Never put a secret or service-role key in a `NEXT_PUBLIC_` variable.
   - `NEXT_PUBLIC_APP_URL` — e.g. `http://localhost:3000`; used to build email-confirmation redirects.
   - **Optional server-only env vars** (never prefix with `NEXT_PUBLIC_`):
     - `SUPABASE_SECRET_KEY` — enables signed upload/view URLs for private `payment-evidence` and `receipt-uploads` buckets.
     - `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL` — enables optional, unconfirmed AI receipt field suggestions (`POST /api/receipts/[id]/extract`).
4. Apply migrations in a disposable/local Supabase project, in filename order: `supabase/migrations/0001_initial_schema.sql` through `supabase/migrations/20270101123309_service_role_least_privilege.sql`. Do not apply directly to a production database without review, and do not edit committed migrations.
5. Configure Supabase Auth URL settings:
   - **Site URL:** `http://localhost:3000` (or your deployed URL).
   - **Redirect URLs:** add `http://localhost:3000/auth/callback` (and the deployed equivalent, e.g. `https://your-app.example/auth/callback`).
   - Email confirmation can be enabled or disabled. The app handles both. If enabled, the callback supports both PKCE `code` exchange and `token_hash` links. For cross-device links, configure the Confirm signup email template to point at your app, for example:
     `{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=signup&next=%2Fworkspace`
6. Start the development server: `npm run dev`.
7. Open `http://localhost:3000`. The browser demo works without Supabase credentials; the `/workspace` area shows a setup notice until `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` are set.

## Checks

Run:

- `npm test` — domain/unit tests, auth-flow tests with fake Supabase Auth clients, workspace service tests, and real-PostgreSQL RLS tests using `@electric-sql/pglite` with a minimal Supabase-compatible `auth` schema/roles. No Docker or live Supabase project is required for `npm test`.
- `npm run typecheck`
- `npm run lint`
- `npm run build`

The PGlite tests apply all SQL migrations in filename order and exercise PostgreSQL RLS with simulated Supabase roles and Auth. See [Continuous integration](docs/CI.md) for the additional checks against a disposable local Supabase stack, required GitHub checks and dependency updates.

Phase 1.5 also adds coverage, formatting, maintainability and security policy gates.
Run npm run test:coverage, npm run quality, npm run security and
npm run audit:dependencies. See the CI documentation for coverage scope, initial
thresholds and disposable PostgreSQL concurrency testing.

## Security principles

- Never store bank passwords, PINs, OTPs, or card credentials.
- Never trust screenshots as independent payment confirmation.
- Keep service-role, AI, and provider keys server-side.
- Enforce tenant isolation with Supabase Row Level Security before exposing financial data.
- Record who performed manual reviews and keep an audit trail.
- Do not send real customer receipts to third-party free AI endpoints until privacy and retention terms have been reviewed.

## License

No license has been selected yet. Do not assume this repository is open source for reuse until a license file is added.
