# Security

ReceiptIQ is an MVP under development. Security reports should identify the
affected commit and use fictional data in a local or disposable environment.

## Reporting a vulnerability

Use GitHub private vulnerability reporting if it is enabled for this repository.
Otherwise, open an issue requesting a private reporting channel without including
the vulnerability details. Do not post credentials, customer information, receipt
images, authentication tokens, or database exports in a public issue.

In the private report, include:

- The affected commit and application area.
- Reproduction steps using fictional records.
- Expected behavior, observed behavior, and potential impact.
- Relevant logs or screenshots with sensitive values removed.

Do not access another person's records or change a hosted environment to
demonstrate a finding.

## Security model

- Screenshots, receipts, and AI suggestions cannot verify settlement.
- Manual confirmation remains distinct from provider verification.
- Merchant data is isolated with PostgreSQL permissions and Row Level Security.
- Private evidence uses signed storage URLs; server credentials stay out of browser
  code.
- Sandbox webhook validation does not change payment or financial records.

See the [security and privacy baseline](docs/SECURITY.md) for engineering controls,
database privilege details, and integration limitations. See the
[repository contents policy](docs/REPOSITORY.md) for files that must remain local.

If a credential is exposed, revoke and rotate it. Removing a file from the current
tree does not erase copies in Git history, pull requests, or clones.
