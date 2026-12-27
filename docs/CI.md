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

## Maintenance

[Dependabot](../.github/dependabot.yml) checks npm packages and GitHub Actions weekly. Review major updates individually. The separate [Dependency audit](../.github/workflows/audit.yml) checks the entire lockfile every Monday at 05:17 UTC and on manual runs. Run `npm audit --audit-level=high` locally to reproduce it. Existing high or critical advisories fail this audit independently of the merge gate. Review fixes and run the full suite before upgrading across major versions.

When updating the Gitleaks binary, update the version and SHA-256 together from the official release. For a secret alert, revoke and rotate the affected credential and remove it from the project. Keep secret values out of logs and issue reports.
