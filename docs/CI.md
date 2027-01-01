# Continuous integration

[ReceiptIQ checks](../.github/workflows/ci.yml) runs on pull requests targeting `main`, merge groups and pushes to `main`. It uses read-only repository permissions and needs no hosted Supabase credentials. It performs no deployment.

## Required check

Branch protection on `main` requires the GitHub Actions check **validate** and an up-to-date branch. The job aggregates every matrix and integration result. A failure, cancellation or skipped dependency cannot produce a passing gate. Administrators retain the ability to push directly and bypass this protection. Keep the job name stable when reorganizing the workflow. Forks need their own branch protection settings.

- Type checking, ESLint, tests and the production build run in parallel. Each runner uses the Node version in `.nvmrc`, caches npm downloads and installs the locked dependency tree with `npm ci`.
- Dependency review blocks newly introduced high or critical advisories. Gitleaks checks the commit history reachable from the tested revision with redaction enabled. GitHub secret scanning and push protection provide separate repository controls.
- The database job initializes a fresh local Supabase stack from the migration directory alone. It tests the real Auth schema, role grants, merchant isolation, payment review, retries, exact ETB totals, audit events and private Storage configuration. It never links to a hosted project.

## Reproduce locally

In a clean checkout, run `npm ci`, `npm run typecheck`, `npm run lint`, `npm test` and `npm run build`. The tests include the same [payment scenario](../supabase/tests/payment-integrity.sql) as the Supabase job, using PGlite without Docker.

For the full database checks, use Bash, Docker, psql and the Supabase CLI version pinned in the workflow. Run from the repository root with the default local Supabase ports free. The hosted runner remaps the 543xx service ports to 243xx to avoid conflicts with outgoing connections.

```bash
(
  set -eu
  repo="$PWD"
  cd "$(mktemp -d)"
  supabase init --yes
  cp -R "$repo/supabase/migrations" supabase/
  trap 'supabase stop --no-backup' EXIT
  supabase start -x studio,edge-runtime,logflare,vector,imgproxy,inbucket
  psql -X -v ON_ERROR_STOP=1 postgresql://postgres:postgres@127.0.0.1:54322/postgres \
    -f "$repo/supabase/tests/payment-integrity.sql" -f "$repo/supabase/tests/private-storage.sql"
)
```

## Phase 1.5 quality and security gates

The application matrix also requires coverage, quality, security policy and a full
lockfile audit. The separate workflow-validation job uses actionlint 1.7.12 with
its release checksum verified before execution. Every action is pinned to a full
commit SHA. All these jobs feed the existing required validate check.

Run these additional commands locally:

- npm run test:coverage — all unit/database tests, source-mapped reports and coverage gates.
- npm run quality — formatting, unused files/dependencies, duplication and gate regression tests.
- npm run security — private environment boundaries, application logging and workflow policy.
- npm run audit:dependencies — fail on high/critical advisories anywhere in the locked tree.
- npm run format — normalize application, test, script and workflow formatting.

### Coverage scope and initial floors

Coverage includes all TypeScript core modules under src/lib, including modules
not loaded by tests. Generated database types, the browser demo store/hooks and
thin Next.js adapters are explicitly excluded in .c8rc.json. Components, pages,
route wiring and browser behavior need Phase 2 end-to-end tests; the reported
percentages are core-library coverage, not whole-application coverage.

| Measure | Required floor |
| --- | ---: |
| Core lines and statements | 90% |
| Core functions | 85% |
| Core branches | 70% |
| Payment-domain branches | 75% |
| Changed executable core lines | 90% |

The original suggestions of 80% across every metric, 95% payment branch coverage
and at most 5% duplication are improvement targets. The initial measured branch
coverage was approximately 73%, payment branch coverage 70%, and duplication 9%.
These floors establish enforceable limits while additional tests improve the
baseline. Do not lower them to accommodate a regression. The duplication gate
allows at most 9% and excludes generated database types.

CI compares changed lines against the pull request base, merge-group base or push
predecessor. Local runs compare to HEAD; set COVERAGE_BASE_REF to a commit to check
a wider change. Missing reports, missing changed-module data and invalid base
commits fail the gate. HTML, LCOV and JSON reports are saved under coverage and
uploaded as a GitHub artifact for seven days.

Formatting-only files are excluded from changed-line enforcement when their
TypeScript syntax trees match the base commit. Changes to identifiers, literals
or operators still require coverage; core-wide floors always apply.

ESLint allows zero warnings and limits core function complexity to 30. Knip checks
unused files and dependencies and missing dependency declarations. Security policy
checks reject unapproved public environment names, missing server-only guards on
private configuration modules, direct application console logging, mutable action
references, elevated workflow permissions and credential-persisting checkouts.
These static checks supplement Next.js server-only enforcement, RLS tests and
Gitleaks; they do not prove the absence of every possible data leak.

### Financial reliability

The PGlite suite tests upgrading a populated Phase 1A schema through all current
migrations. It checks that existing records and exact ETB amounts survive, new
manual workflows function, and other merchants cannot read the ledger. Existing
tests inject audit failures to verify complete transaction rollback and safe retry.

The disposable Supabase job additionally runs npm run test:database:concurrency
(or node scripts/test-concurrency.mjs without installing npm dependencies). This
uses separate psql processes and a coordinator row lock to ensure both workers
overlap. It checks simultaneous submission retries and merchant confirmations:
one pending submission, one manual income of exactly ETB 125.01, one review audit
event, and a safe conflict for the losing reviewer. Fictional test rows remain only
in the disposable database until it is stopped. Do not point it at a hosted project.

Local concurrency testing requires psql and a disposable Supabase stack on port
24322 (the default) or 54322. For the latter, set RECEIPTIQ_TEST_DATABASE_URL to
postgresql://postgres:postgres@127.0.0.1:54322/postgres. PGlite is not a substitute
for this multi-connection concurrency check.

## Maintenance

[Dependabot](../.github/dependabot.yml) checks npm packages and GitHub Actions weekly. Review major updates individually. The separate [Dependency audit](../.github/workflows/audit.yml) checks the entire lockfile every Monday at 05:17 UTC and on manual runs. Run `npm audit --audit-level=high` locally to reproduce it. Existing high or critical advisories fail this audit independently of the merge gate. Review fixes and run the full suite before upgrading across major versions.

When updating the Gitleaks binary, update the version and SHA-256 together from the official release. For a secret alert, revoke and rotate the affected credential and remove it from the project. Keep secret values out of logs and issue reports.
