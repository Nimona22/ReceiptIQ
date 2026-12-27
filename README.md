# ReceiptIQ

**Verify. Organize. Understand.**

ReceiptIQ is a receipt and transaction management platform for individuals and small businesses. The first working prototype targets campus merchants: create payment requests, accept customer-submitted transaction references, review submissions, and keep a simple transaction record.

> **Trust boundary:** a screenshot or uploaded receipt is not proof that money arrived. A payment may be labelled **Verified** only after confirmation from an authorized payment-provider source. The current browser demo supports **Pending review** and **Manually confirmed** states only; it is not connected to a bank.

## What's implemented

### Account and merchant workspace (Supabase, Phase 1A)
- Email/password sign-up, sign-in, sign-out and email-confirmation callback using cookie-based Supabase SSR sessions.
- Session refresh in Next.js middleware and a protected `/workspace` area.
- Self-service profile (display name only; account role is not client-writable, so users cannot promote themselves to `merchant` or `admin`).
- Merchant workspace onboarding and updates. Ownership (`owner_user_id`) is derived server-side from the verified account and enforced by RLS; onboarding handles duplicate submissions.
- Real-PostgreSQL tested RLS policies for profiles and merchants. Financial tables remain closed to client roles in this phase.

### Browser demo (existing, unchanged storage)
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

- Payment requests, customer submissions, review queue records and demo income are still stored only in browser localStorage. They are not shared between devices or users and are not protected by Supabase authentication or RLS yet.
- Financial tables (`payment_requests`, `payment_submissions`, `receipts`, `transactions`, `audit_events`) intentionally have no client policies or privileges in Phase 1A. Their workflows and policies belong to later phases.
- No bank/payment-provider integration is connected.
- No automatic payment verification is performed.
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
4. Apply migrations in a disposable/local Supabase project, in order: `supabase/migrations/0001_initial_schema.sql`, then `supabase/migrations/0002_auth_workspace_foundation.sql`. Do not apply to a production database and do not edit the committed `0001` migration.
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

The PGlite tests exercise migrations `0001` and `0002` with actual RLS and table privileges. They are not a substitute for also applying and checking migrations in a disposable Supabase project before deployment, especially because Supabase's managed `auth` schema and grants are simulated locally.

## Security principles

- Never store bank passwords, PINs, OTPs, or card credentials.
- Never trust screenshots as independent payment confirmation.
- Keep service-role, AI, and provider keys server-side.
- Enforce tenant isolation with Supabase Row Level Security before exposing financial data.
- Record who performed manual reviews and keep an audit trail.
- Do not send real customer receipts to third-party free AI endpoints until privacy and retention terms have been reviewed.

## License

No license has been selected yet. Do not assume this repository is open source for reuse until a license file is added.
