# ReceiptIQ

**Verify. Organize. Understand.**

ReceiptIQ is a receipt and transaction management platform for individuals and small businesses. The initial MVP focuses on campus merchants: recording payment requests, reviewing payment evidence, organizing receipts, and maintaining trustworthy transaction records.

> **Trust boundary:** a screenshot or uploaded receipt is not proof that money arrived. A transaction may be marked **Verified** only after confirmation from an authorized payment-provider source. Until a provider integration exists, user-submitted references and evidence remain **Pending review** or **Manually recorded**.

## Product scope

The MVP is built around four connected capabilities:

1. **Payment records and verification** — create merchant payment requests, record submitted payment references, and support provider-backed verification when an authorized integration is available.
2. **Receipt management** — upload, store, and organize receipts; extract text with local/browser OCR where practical; allow human correction.
3. **Transaction management** — maintain income and expense records, searchable history, and clear provenance/status.
4. **Financial summaries** — deterministic totals, category summaries, and basic reports from database records.

AI is optional assistance for receipt interpretation, categorization, and explanations. AI is never the source of truth for payment status or financial calculations.

## MVP users

- **Merchant:** creates payment requests, reviews submitted evidence, manages receipts, and views business transactions.
- **Student/customer:** pays using their existing banking app and may submit a transaction reference or receipt evidence.
- **Administrator:** manages platform configuration and handles disputes/support.

## Technology baseline

- Next.js + TypeScript for the web application.
- Supabase PostgreSQL, Auth, and Storage for managed backend services.
- Vercel for deployment and server-side functions.
- Browser/local OCR (evaluate Tesseract.js against real, consented sample receipts).
- Optional OpenAI-compatible AI gateway or local Ollama for non-critical assistance.

See [docs/PRODUCT.md](docs/PRODUCT.md), [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), and [AGENTS.md](AGENTS.md) before implementation.

## Current status

This repository contains the product and engineering baseline for the MVP. It does **not** yet claim a live bank integration. Provider access, API permissions, webhook authenticity, and settlement semantics must be validated before enabling automatic verification.

## Local setup

1. Install Node.js (LTS) and npm.
2. Copy `.env.example` to `.env.local` and fill in Supabase values.
3. Install dependencies with `npm install`.
4. Run `npm run dev`.

The application scaffold and implementation are the next development step. Environment variables and provider credentials must never be committed.

## Security principles

- Never store bank passwords, PINs, OTPs, or card credentials.
- Never trust screenshots as independent payment confirmation.
- Keep API secrets server-side.
- Enforce tenant isolation with Supabase Row Level Security.
- Record who performed manual reviews and keep an audit trail.
- Do not send real personal/financial documents to free AI endpoints unless their privacy terms and data handling have been reviewed.

## License

License not yet selected. Do not assume this project is open source for reuse until a license file is added.
