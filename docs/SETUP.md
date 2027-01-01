# Local setup

Use Node.js 22 (see [`.nvmrc`](../.nvmrc)) and npm. Install the locked dependency
tree from the repository root:

```sh
npm ci
```

## Browser demo

Leave `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` unset,
then run:

```sh
npm run dev
```

Open `http://localhost:3000`. Merchant demo records live in localStorage in that
browser profile. They are not authenticated, shared across devices, or migrated
into Supabase when you sign in. Use fictional information only.

See [demo mode](DEMO_MODE.md) and the [demo script](DEMO_SCRIPT.md) for a walkthrough.

## Supabase configuration

Copy [`.env.example`](../.env.example) to `.env.local`. In PowerShell:

```powershell
Copy-Item .env.example .env.local
```

Or in Bash:

```sh
cp .env.example .env.local
```

If `.env.local` already exists, edit that file instead of replacing it. It is
ignored by Git. Keep real values out of the example file, screenshots, and logs.

| Variable                                | Visibility  | Purpose                                                                                   |
| --------------------------------------- | ----------- | ----------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`              | Browser     | Supabase project URL; required for persisted workflows                                    |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`  | Browser     | Publishable key; required with the project URL                                            |
| `NEXT_PUBLIC_APP_URL`                   | Browser     | Application origin used for email-confirmation redirects; `http://localhost:3000` locally |
| `SUPABASE_SECRET_KEY`                   | Server only | Signed upload/view URLs and downloads for private evidence and receipts                   |
| `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL` | Server only | Optional AI receipt field suggestions; leave unset for manual entry                       |
| `PAYMENT_PROVIDER_WEBHOOK_SECRET`       | Server only | Optional signature validation for the non-mutating sandbox webhook                        |

Never put a secret or service-role key in a `NEXT_PUBLIC_` variable. The application
checks for common private-key formats, but correct environment configuration
remains required.

`PAYMENT_PROVIDER_BASE_URL` and `PAYMENT_PROVIDER_API_KEY` are reserved example
settings. Leave them unset: no real provider integration is connected, and setting
these variables does not enable payment verification.

### Apply the database migrations

Use a disposable local or development Supabase project. Apply every SQL file in
[`supabase/migrations/`](../supabase/migrations/) in filename order, beginning with
`0001_initial_schema.sql` and ending with
`20270101123309_service_role_least_privilege.sql`. Do not edit committed migrations.

For the repeatable disposable-stack procedure, see [CI reproduction](CI.md#reproduce-locally).
Hosted migration rollout requires a separate review; these instructions do not
authorize changes to a production database.

Migration `0009_lock_down_provider_verification.sql` restricts the historical
provider-verification RPC and event table. The final service-role migration
restricts application-table/function access and default grants. These database
restrictions take effect only after the migrations are applied; deploying the
application alone does not change grants. Details and existing-record caveats are
in the [security baseline](SECURITY.md).

### Configure email confirmation

In the Supabase Auth URL settings, configure:

- **Site URL:** `http://localhost:3000` locally, or your deployed application origin.
- **Redirect URLs:** `http://localhost:3000/auth/callback` and the corresponding
  callback URL for any deployed environment.

Email confirmation may be enabled or disabled. When enabled, the callback accepts
PKCE `code` exchange and `token_hash` links. For confirmation links opened on a
different device, configure the Confirm signup email template to point at the
application, for example:

```text
{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=signup&next=%2Fworkspace
```

### Start the application

```sh
npm run dev
```

Restart the development server after changing environment variables. Open
`http://localhost:3000`, create or sign into an account, and complete the profile
and merchant setup at `/workspace`.

Private uploads require the server-only storage key and the migrated private
buckets. AI suggestions are optional and require human review. The sandbox webhook
does not change financial records or confirm settlement.

## Validation

Run the checks described in [CONTRIBUTING.md](../CONTRIBUTING.md) and [CI.md](CI.md).
Unit and PGlite tests use isolated databases and fictional records; they do not
apply migrations to a hosted Supabase project.
