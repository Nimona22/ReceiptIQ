<img src="src/app/icon.svg" alt="ReceiptIQ logo" width="56" height="56" />

# ReceiptIQ

**Receipt and transaction management for campus merchants.**

ReceiptIQ helps merchants create payment requests, review customer-submitted
references and evidence, organize receipts, and maintain a transaction ledger.

[Setup guide](docs/SETUP.md) · [Documentation](docs/README.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)

> **Payment evidence is not settlement confirmation.** Screenshots, receipt
> images, and AI suggestions cannot verify a payment. Human approvals are labelled
> `manually_confirmed`. No bank or payment-provider integration is connected.

## Features

- Email/password authentication and merchant workspaces with Supabase.
- Payment requests, customer reference submissions, private evidence uploads, and
  a manual review queue with an audit trail.
- Receipt archiving, field corrections, and optional AI extraction suggestions
  that require human review.
- A transaction ledger with integer minor-unit money handling and deterministic
  reporting.
- A browser demo using fictional records when Supabase is not configured.

Built with Next.js App Router, React, TypeScript in strict mode, Supabase
Auth/PostgreSQL/Storage, and Zod. Database tests use PGlite; CI also checks a
disposable local Supabase stack.

## Application modes

| Mode                | Storage and access                                                      | Use                                               |
| ------------------- | ----------------------------------------------------------------------- | ------------------------------------------------- |
| Browser demo        | Browser localStorage; no authentication or cross-device sharing         | Explore the merchant workflow with fictional data |
| Supabase configured | Authenticated merchant workspaces, PostgreSQL, RLS, and private Storage | Develop and test persisted workflows              |

Demo records stay in the browser. Signing in does not migrate them into Supabase.
Neither mode provides automatic payment verification.

## Quickstart

Use Node.js 22, as specified in [`.nvmrc`](.nvmrc), and npm. From a checkout:

```sh
npm ci
npm run dev
```

Open `http://localhost:3000`. For the browser demo, leave the Supabase environment
variables unset. Use fictional data only.

For authenticated persistence, private uploads, and optional AI suggestions,
follow the [setup guide](docs/SETUP.md). It covers environment variables, database
migrations, and email confirmation.

## Repository layout

```text
src/                   Application UI, routes, and domain services
supabase/migrations/   Versioned schema, permissions, and workflows
supabase/tests/        Database integrity and private-storage checks
tests/                 Domain, service, authorization, and RLS tests
scripts/               Quality, security, and database tooling
docs/                  Product and engineering documentation
.github/               CI, dependency updates, and review guidance
```

Local credentials, hosted-project links, customer data, and generated artifacts
are excluded from version control. See [Repository contents and local files](docs/REPOSITORY.md).

## Development checks

| Command                | Purpose                                          |
| ---------------------- | ------------------------------------------------ |
| `npm run typecheck`    | TypeScript checks                                |
| `npm run lint`         | ESLint with zero warnings                        |
| `npm test`             | Domain, service, auth, and database/RLS tests    |
| `npm run build`        | Production build                                 |
| `npm run security`     | Private configuration and workflow policy checks |
| `npm run scan:secrets` | Staged-file credential checks                    |

Unit and PGlite tests do not require a hosted Supabase project or Docker.
[CI documentation](docs/CI.md) covers coverage, formatting, dependency auditing,
and disposable Supabase integration checks.

## Documentation

- [Product requirements](docs/PRODUCT.md) and [architecture](docs/ARCHITECTURE.md).
- [Data model](docs/DATA_MODEL.md) and [API contract](docs/API_CONTRACT.md).
- [Security baseline](docs/SECURITY.md) and [design system](docs/DESIGN_SYSTEM.md).
- [Documentation index](docs/README.md) for setup, demo instructions, decisions,
  and implementation planning.

Before contributing, read [CONTRIBUTING.md](CONTRIBUTING.md) and
[AGENTS.md](AGENTS.md). Report sensitive security issues through the process in
[SECURITY.md](SECURITY.md).

## Project status

This is an MVP under development. The demo supports workflow evaluation and
university presentations; use fictional customer and payment information.

- Provider verification is reserved for a future authorized integration.
- The sandbox webhook is a non-mutating simulation, even for a signed `settled`
  event. See the [sandbox contract](docs/API_CONTRACT.md#sandbox-webhook-simulation).
- AI extraction is optional and non-authoritative. Manual entry remains available.
- Production work includes shared rate limiting, dispute handling, and further
  browser and integration testing. See the [implementation plan](docs/IMPLEMENTATION_PLAN.md).

## License

No license has been selected. Do not assume this repository is open source for
reuse until a license file is added.
