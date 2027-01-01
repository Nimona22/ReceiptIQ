# Repository contents

The public repository contains the files needed to understand, build, test, and
review ReceiptIQ. Local credentials, customer data, hosted-project links, and
generated artifacts belong outside version control.

For installation, see the [setup guide](SETUP.md). For development and reporting
guidance, see [CONTRIBUTING.md](../CONTRIBUTING.md) and
[SECURITY.md](../SECURITY.md).

## Files to publish

| Path                                                          | Purpose                                                         |
| ------------------------------------------------------------- | --------------------------------------------------------------- |
| `src/`                                                        | Application pages, components, server routes, and domain code   |
| `CONTRIBUTING.md`, `SECURITY.md`                              | Contribution workflow and security reporting                    |
| `tests/`, `supabase/tests/`                                   | Tests using fictional records and disposable databases          |
| `supabase/migrations/`                                        | Versioned schema, permissions, and workflow changes             |
| `scripts/`                                                    | Reusable development and quality checks                         |
| `docs/`, `README.md`, `AGENTS.md`                             | Product, architecture, security, and contributor guidance       |
| `.github/`, `.husky/pre-commit`, `.husky/pre-push`            | Review automation and shared checks                             |
| `package.json`, `package-lock.json`                           | Dependencies and reproducible npm installs                      |
| TypeScript, Next.js, lint, format, and coverage configuration | Shared build and quality settings                               |
| `.env.example`                                                | Documented environment names with blank or local example values |

Source code that uses a secret on the server is appropriate to publish. The
secret's value belongs in a local environment file or the deployment platform's
secret settings. SQL migrations and security tests should remain reviewable.

## Files to keep local

[`.gitignore`](../.gitignore) excludes these categories:

- Environment files, private keys, credential files, and secret directories.
- Supabase CLI state under `supabase/.temp/` and `supabase/.branches/`, plus local
  Vercel links. These can identify a hosted project or contain connection data.
- Dependencies, builds, coverage output, logs, browser sessions, screenshots,
  network recordings, and diagnostics. Put ad hoc review artifacts under `out/`.
- Root-level `private/`, `data/`, `uploads/`, `receipts/`, `evidence/`,
  `payment-evidence/`, `receipt-uploads/`, and `backups/`, plus database dump and
  SQLite files. These rules do not hide application routes under `src/app/`.
- Personal editor settings, agent workspaces, generated Husky support files, and
  editor recovery files. Shared agent guidance stays in `AGENTS.md`.

Never add real receipts, customer records, OCR results, authentication state, or
production database exports to fixtures or documentation. Test data must be
fictional. Review any new file type before publishing it; ignore rules cannot
identify sensitive content inside an otherwise ordinary source or document file.

## Review before publishing

From the repository root, inspect what Git would publish:

```sh
git status --short
git diff --cached --stat
git diff --cached
git ls-files --cached --ignored --exclude-standard
npm run scan:secrets
```

The `git ls-files` command should produce no paths. The staged secret scan checks
common credential patterns and sensitive filenames; CI separately runs Gitleaks
over reachable commit history. Neither check proves that every kind of personal
or financial data has been removed.

`.gitignore` affects untracked files. To stop tracking an existing local file, use
`git rm --cached -- path/to/file`; add `-r` for a directory. This preserves the
working copy and stages its removal from the repository. Review and commit the
removal together with the ignore rule. Do not use `git add -f` to bypass these
rules for private data.

Removing a tracked file does not remove earlier copies from commits, branches,
tags, pull requests, or clones. If a credential has been committed, revoke and
rotate it first, then coordinate any required history cleanup. Avoid copying the
value into issue reports, logs, or public remediation notes. Local ignore changes
alone do not change the files already visible on GitHub.
