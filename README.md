# ReceiptIQ

**Verify. Organize. Understand.**

ReceiptIQ is a receipt and transaction management platform for individuals and small businesses. The first working prototype targets campus merchants: create payment requests, accept customer-submitted transaction references, review submissions, and keep a simple transaction record.

> **Trust boundary:** a screenshot or uploaded receipt is not proof that money arrived. A payment may be labelled **Verified** only after confirmation from an authorized payment-provider source. The current browser demo supports **Pending review** and **Manually confirmed** states only; it is not connected to a bank.

## What's implemented

- Merchant dashboard with sample payment activity.
- Create ETB payment requests with expiry.
- Customer-facing payment request page.
- Submit provider name, transaction reference and amount.
- Detect duplicate references within the local demo data.
- Merchant review queue with manual confirm/reject and rejection reason.
- Record demo income after manual confirmation.
- Store demo activity in browser localStorage.

See [docs/DEMO_MODE.md](docs/DEMO_MODE.md) for the demo workflow and limitations.

## Current demo limitations

- Data is local to one browser profile and is not shared between devices or users.
- No Supabase persistence or authentication is wired into the UI yet.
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

## Run locally

Requirements: Node.js 22 LTS and npm.

1. Clone the repository.
2. Install dependencies: `npm install`.
3. Start the development server: `npm run dev`.
4. Open `http://localhost:3000`.

The browser demo works without Supabase or AI API credentials. Supabase variables are for the next persistence/auth milestone.

## Security principles

- Never store bank passwords, PINs, OTPs, or card credentials.
- Never trust screenshots as independent payment confirmation.
- Keep service-role, AI, and provider keys server-side.
- Enforce tenant isolation with Supabase Row Level Security before exposing financial data.
- Record who performed manual reviews and keep an audit trail.
- Do not send real customer receipts to third-party free AI endpoints until privacy and retention terms have been reviewed.

## License

No license has been selected yet. Do not assume this repository is open source for reuse until a license file is added.
