# Contributing

Keep changes focused and explain the resulting behavior. Start with the
[setup guide](docs/SETUP.md), [architecture](docs/ARCHITECTURE.md), and
[AGENTS.md](AGENTS.md), which lists the required product and engineering reading.

## Working on a change

1. Create a branch for a focused change.
2. Use fictional fixtures and a local or disposable development database.
3. Update documentation when behavior, setup, or contracts change.
4. Add meaningful tests for changes to financial behavior, authorization, retries,
   duplicate handling, or status transitions.
5. Explain the problem, resulting behavior, validation, and unresolved integration
   requirements in the pull request.

Use TypeScript strict mode and validate external input at server boundaries.
Schema changes belong in new migrations; preserve existing migration history.

## Product rules

- Evidence and AI output cannot prove payment settlement.
- Human review uses `manually_confirmed`; `verified` requires an authorized provider
  integration. The current sandbox only simulates webhook validation.
- Scope merchant records by `merchant_id` and enforce access in PostgreSQL/RLS.
- Calculate authoritative totals deterministically from persisted records.
- Keep credentials server-side and uploaded evidence private.

## Checks

Use focused checks while working. Before submitting, run:

```sh
npm run typecheck
npm run lint
npm test
npm run build
npm run security
npm run scan:secrets
```

CI also requires `npm run test:coverage`, `npm run quality`,
`npm run audit:dependencies`, and disposable Supabase integration checks. See
[CI.md](docs/CI.md) for coverage scope, thresholds, and local reproduction. Report
which checks you ran and any failures or checks you could not run.

## Sharing files and reports

Follow the [repository contents policy](docs/REPOSITORY.md). Keep local credentials,
customer records, real receipts, database exports, browser sessions, and generated
artifacts out of commits and issue attachments. Use `.env.example` to document
configuration names with blank or local example values.

For security-sensitive findings, follow [SECURITY.md](SECURITY.md).
