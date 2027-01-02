import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { describe, it } from "node:test";
import { PGlite, type Transaction } from "@electric-sql/pglite";
import { POST as simulateWebhook } from "../src/app/api/webhooks/[provider]/route";
import {
  computeWebhookSignature,
  WEBHOOK_SIGNATURE_HEADER,
  type WebhookSimulationResponseDTO,
} from "../src/lib/payments/webhook";

const requireFromHere = createRequire(__filename);
// PGlite's contrib subpath has ESM-only type metadata, so load its CJS build
// through createRequire for the CommonJS test runner.
const { pgcrypto } = requireFromHere("@electric-sql/pglite/contrib/pgcrypto") as {
  pgcrypto: unknown;
};

const USER_A = "11111111-1111-4111-8111-111111111111";
const USER_B = "22222222-2222-4222-8222-222222222222";
const USER_C = "33333333-3333-4333-8333-333333333333";

const FINANCIAL_TABLES = [
  "payment_requests",
  "payment_submissions",
  "receipts",
  "transactions",
  "audit_events",
] as const;

// Minimal Supabase-compatible baseline (roles, auth schema, auth.uid() and
// default table privileges) so the real migration SQL runs against Postgres.
const SUPABASE_BASELINE_SQL = `
create schema if not exists auth;
create role anon nologin noinherit;
create role authenticated nologin noinherit;
create role service_role nologin noinherit bypassrls;
create role authenticator nologin noinherit;
grant anon, authenticated, service_role to authenticator;

create table auth.users (
  id uuid primary key,
  email text unique
);

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid
$$;

grant usage on schema public to anon, authenticated, service_role;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;

-- Match the broad Supabase ACL baseline, including service_role's Dxtm
-- (TRUNCATE/REFERENCES/TRIGGER/MAINTAIN), not just row-level privileges.
-- Global PUBLIC function EXECUTE exists independently of per-schema grants.
alter default privileges for role postgres grant execute on functions to public;
alter default privileges for role postgres in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges for role postgres in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges for role postgres in schema public grant all on functions to anon, authenticated, service_role;

-- Minimal Storage ACL surface, with its own owner and defaults. Application
-- migrations must preserve it; this does not emulate the hosted Storage API.
create role supabase_storage_admin nologin noinherit;
create schema storage authorization supabase_storage_admin;
grant usage on schema storage to anon, authenticated, service_role;
set role supabase_storage_admin;
alter default privileges in schema storage grant all on tables to anon, authenticated, service_role;
alter default privileges in schema storage grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema storage grant all on functions to anon, authenticated, service_role;
create table storage.buckets (
  id text primary key, name text not null, public boolean not null default false,
  file_size_limit bigint, allowed_mime_types text[]
);
create table storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text not null references storage.buckets(id), name text not null
);
alter table storage.buckets enable row level security;
alter table storage.objects enable row level security;
create sequence storage.test_object_sequence;
create function storage.test_object_name(text) returns text language sql as 'select $1';
reset role;
`;

async function createTestDatabase(
  beforeWorkflowUpgrade?: (db: PGlite) => Promise<void>,
  beforeProviderLockdown?: (db: PGlite) => Promise<void>,
  beforeServiceRoleLockdown?: (db: PGlite) => Promise<void>,
  beforeEvidenceBinding?: (db: PGlite) => Promise<void>,
): Promise<PGlite> {
  const db = new PGlite({ extensions: { pgcrypto } as never });
  await db.exec(SUPABASE_BASELINE_SQL);

  const migrationsDir = path.join(process.cwd(), "supabase", "migrations");
  const migrationFiles = fs
    .readdirSync(migrationsDir)
    .filter((file) => file.endsWith(".sql"))
    .sort();

  for (const file of migrationFiles) {
    if (file.startsWith("0004_") && beforeWorkflowUpgrade) await beforeWorkflowUpgrade(db);
    if (file.startsWith("0009_") && beforeProviderLockdown) await beforeProviderLockdown(db);
    if (file.endsWith("_service_role_least_privilege.sql") && beforeServiceRoleLockdown) {
      await beforeServiceRoleLockdown(db);
    }
    if (file.endsWith("_0011_bind_evidence_to_payment_request.sql") && beforeEvidenceBinding) {
      await beforeEvidenceBinding(db);
    }
    const sql = fs.readFileSync(path.join(migrationsDir, file), "utf8");
    await db.exec(sql);
  }

  await db.query("insert into auth.users (id, email) values ($1, $2), ($3, $4), ($5, $6)", [
    USER_A,
    "alice@example.test",
    USER_B,
    "bob@example.test",
    USER_C,
    "carol@example.test",
  ]);

  return db;
}

async function withDatabase(run: (db: PGlite) => Promise<void>): Promise<void> {
  const db = await createTestDatabase();
  try {
    await run(db);
  } finally {
    await db.close();
  }
}

async function asRole<T>(
  db: PGlite,
  role: "anon" | "authenticated" | "service_role",
  userId: string | null,
  run: (tx: Transaction) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.exec(`set local role ${role}`);
    if (userId) {
      await tx.query(
        "select set_config('request.jwt.claims', $1, true), set_config('request.jwt.claim.sub', $2, true)",
        [JSON.stringify({ sub: userId, role: "authenticated", aud: "authenticated" }), userId],
      );
    } else {
      await tx.query(
        "select set_config('request.jwt.claims', $1, true), set_config('request.jwt.claim.sub', $2, true)",
        ["", ""],
      );
    }
    return run(tx);
  });
}

function asAnon<T>(db: PGlite, run: (tx: Transaction) => Promise<T>): Promise<T> {
  return asRole(db, "anon", null, run);
}

function asUser<T>(db: PGlite, userId: string, run: (tx: Transaction) => Promise<T>): Promise<T> {
  return asRole(db, "authenticated", userId, run);
}

function asServiceRole<T>(db: PGlite, run: (tx: Transaction) => Promise<T>): Promise<T> {
  return asRole(db, "service_role", null, run);
}

async function seedProfile(db: PGlite, id: string, displayName: string): Promise<void> {
  await db.query("insert into public.profiles (id, display_name) values ($1, $2)", [
    id,
    displayName,
  ]);
}

async function seedMerchant(db: PGlite, userId: string, displayName: string): Promise<string> {
  const result = await asUser(db, userId, (tx) =>
    tx.query<{ id: string }>(
      "insert into public.merchants (owner_user_id, display_name) values ($1, $2) returning id",
      [userId, displayName],
    ),
  );
  const id = result.rows[0]?.id;
  assert.ok(id, "merchant insert should return an id");
  return id;
}

type CreatedRequest = { id: string; public_code: string; status: string };

async function createPaymentRequest(
  db: PGlite,
  userId: string,
  merchantId: string,
  overrides: {
    description?: string;
    amountMinor?: number;
    currency?: string;
    expiresAt?: string | null;
  } = {},
): Promise<CreatedRequest> {
  const result = await asUser(db, userId, (tx) =>
    tx.query<CreatedRequest>(
      `insert into public.payment_requests
         (merchant_id, description, amount_minor, currency, expires_at, created_by)
       values ($1, $2, $3, $4, $5, $6)
       returning id, public_code, status`,
      [
        merchantId,
        overrides.description ?? "Campus lunch",
        overrides.amountMinor ?? 12500,
        overrides.currency ?? "ETB",
        overrides.expiresAt ?? null,
        userId,
      ],
    ),
  );
  const row = result.rows[0];
  assert.ok(row, "payment_request insert should return a row");
  return row;
}

type SubmitResult = { submission_id: string; status: string; message: string };

async function submitAs(
  db: PGlite,
  userId: string | null,
  params: {
    publicCode: string;
    provider: string;
    reference: string;
    amountMinor: number;
    currency?: string | null;
    evidence?: string | null;
    idempotencyKey?: string | null;
  },
): Promise<SubmitResult> {
  const run = (tx: Transaction) =>
    params.idempotencyKey === undefined
      ? tx.query<SubmitResult>(
          "select * from public.submit_payment_reference($1, $2, $3, $4, $5, $6)",
          [
            params.publicCode,
            params.provider,
            params.reference,
            params.amountMinor,
            params.currency ?? null,
            params.evidence ?? null,
          ],
        )
      : tx.query<SubmitResult>(
          "select * from public.submit_payment_reference($1, $2, $3, $4, $5, $6, $7)",
          [
            params.publicCode,
            params.provider,
            params.reference,
            params.amountMinor,
            params.currency ?? null,
            params.evidence ?? null,
            params.idempotencyKey,
          ],
        );
  const result = userId === null ? await asAnon(db, run) : await asUser(db, userId, run);
  const row = result.rows[0];
  assert.ok(row, "submit_payment_reference should return a row");
  return row;
}

type ReviewResult = {
  submission_id: string;
  status: string;
  request_status: string;
  transaction_id: string | null;
  message: string;
};

async function reviewAs(
  db: PGlite,
  userId: string,
  submissionId: string,
  decision: string,
  reason: string | null = null,
): Promise<ReviewResult> {
  const result = await asUser(db, userId, (tx) =>
    tx.query<ReviewResult>("select * from public.review_payment_submission($1, $2, $3)", [
      submissionId,
      decision,
      reason,
    ]),
  );
  const row = result.rows[0];
  assert.ok(row, "review_payment_submission should return a row");
  return row;
}

async function expectReject(promise: Promise<unknown>, pattern: RegExp): Promise<void> {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof Error, "Expected a database error");
    assert.match(error.message, pattern);
    return true;
  });
}

type PolicyRow = {
  tablename: string;
  policyname: string;
  cmd: string;
  roles: string[] | string;
  qual: string | null;
  with_check: string | null;
};

const APPLICATION_TABLES = [
  "profiles",
  "merchants",
  ...FINANCIAL_TABLES,
  "provider_webhook_events",
];
const APPLICATION_FUNCTIONS = [
  "public.get_public_payment_request(text)",
  "public.submit_payment_reference(text,text,text,bigint,text,text,text)",
  "public.review_payment_submission(uuid,text,text)",
  "public.create_manual_transaction(text,text,bigint,text,text,timestamptz)",
  "public.confirm_receipt_fields(uuid,text,date,bigint,text)",
  "public.record_receipt_extraction_result(uuid,text,text,date,bigint,text)",
  "public.verify_payment_submission_from_provider(text,text,uuid,bigint,text,text,text,text)",
];
const TABLE_PRIVILEGES = [
  "SELECT",
  "INSERT",
  "UPDATE",
  "DELETE",
  "TRUNCATE",
  "REFERENCES",
  "TRIGGER",
  "MAINTAIN",
];

async function serviceRolePrivileges(db: PGlite) {
  const tables = await db.query<{ name: string; privilege: string; allowed: boolean }>(
    `select name, privilege, has_table_privilege('service_role', format('public.%I', name), privilege) as allowed
     from unnest($1::text[]) names(name) cross join unnest($2::text[]) privileges(privilege)
     order by name, privilege`,
    [APPLICATION_TABLES, TABLE_PRIVILEGES],
  );
  const functions = await db.query<{ signature: string; allowed: boolean }>(
    `select signature, has_function_privilege('service_role', signature, 'EXECUTE') as allowed
     from unnest($1::text[]) signatures(signature) order by signature`,
    [APPLICATION_FUNCTIONS],
  );
  return { tables: tables.rows, functions: functions.rows };
}

async function preservedPrivilegeState(db: PGlite) {
  const queries = {
    roles:
      "select rolname, rolsuper, rolinherit, rolcreaterole, rolcreatedb, rolcanlogin, rolreplication, rolbypassrls from pg_roles order by rolname",
    memberships: "select * from pg_auth_members order by roleid, member",
    schemas: "select nspname, nspowner, nspacl from pg_namespace order by nspname",
    functions:
      "select p.oid, p.proowner, p.prosecdef, pg_get_functiondef(p.oid) as definition from pg_proc p where p.pronamespace in ('public'::regnamespace, 'storage'::regnamespace) and p.prokind = 'f' order by p.oid",
    tableOwners:
      "select oid, relowner, relrowsecurity from pg_class where relnamespace in ('public'::regnamespace, 'storage'::regnamespace) order by oid",
    storageAcls:
      "select relname, relacl from pg_class where relnamespace = 'storage'::regnamespace order by relname",
    storageDefaults:
      "select * from pg_default_acl where defaclnamespace = 'storage'::regnamespace order by oid",
    storageFunctionAcls:
      "select proname, proacl from pg_proc where pronamespace = 'storage'::regnamespace order by proname",
    storageBuckets: "select * from storage.buckets order by id",
    clientColumnPrivileges: `select r.rolname, c.relname, a.attname, privilege,
      has_column_privilege(r.oid, c.oid, a.attnum, privilege) as allowed
      from pg_roles r cross join pg_class c join pg_attribute a on a.attrelid = c.oid
      cross join unnest(array['SELECT','INSERT','UPDATE','REFERENCES']) privileges(privilege)
      where r.rolname in ('anon','authenticated') and c.relnamespace = 'public'::regnamespace
        and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped
      order by r.rolname, c.relname, a.attnum, privilege`,
    clientTablePrivileges: `select r.rolname, c.relname, privilege, has_table_privilege(r.oid, c.oid, privilege) as allowed
      from pg_roles r cross join pg_class c
      cross join unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']) privileges(privilege)
      where r.rolname in ('anon','authenticated') and c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
      order by r.rolname, c.relname, privilege`,
    clientFunctionPrivileges: `select r.rolname, signature, has_function_privilege(r.oid, signature, 'EXECUTE') as allowed
      from pg_roles r cross join unnest($1::text[]) signatures(signature)
      where r.rolname in ('anon','authenticated') order by r.rolname, signature`,
  };
  const state: Record<string, unknown[]> = {};
  for (const [name, sql] of Object.entries(queries)) {
    state[name] = (
      await db.query(sql, name === "clientFunctionPrivileges" ? [APPLICATION_FUNCTIONS] : [])
    ).rows;
  }
  return state;
}

describe("ReceiptIQ Phase 1A/1B database security (real Postgres RLS via PGlite)", () => {
  it("service_role migration removes all eight-table and seven-function privileges while preserving client and Storage ACLs", async () => {
    let before: Awaited<ReturnType<typeof preservedPrivilegeState>> | undefined;
    let after: Awaited<ReturnType<typeof preservedPrivilegeState>> | undefined;
    const db = await createTestDatabase(
      undefined,
      undefined,
      async (legacy) => {
        const version = await legacy.query<{ version: number }>(
          "select current_setting('server_version_num')::int as version",
        );
        assert.ok(version.rows[0]!.version >= 170000, "MAINTAIN requires PostgreSQL 17 or newer");
        const privileges = await serviceRolePrivileges(legacy);
        assert.equal(privileges.tables.length, 64);
        for (const row of privileges.tables) {
          assert.equal(
            row.allowed,
            row.name !== "provider_webhook_events",
            row.name + " " + row.privilege,
          );
        }
        assert.equal(privileges.functions.length, 7);
        for (const row of privileges.functions) {
          assert.equal(
            row.allowed,
            !row.signature.includes("verify_payment_submission_from_provider"),
            row.signature,
          );
        }
        before = await preservedPrivilegeState(legacy);
      },
      async (upgraded) => {
        after = await preservedPrivilegeState(upgraded);
      },
    );
    try {
      assert.ok(before, "The CLI-generated service-role migration must run after 0009");
      assert.ok(after, "Capture the service-role upgrade before the evidence RPC replacement");
      assert.deepEqual(after, before);
      const privileges = await serviceRolePrivileges(db);
      assert.equal(privileges.tables.length, 64);
      for (const row of privileges.tables)
        assert.equal(row.allowed, false, row.name + " " + row.privilege);
      for (const row of privileges.functions) assert.equal(row.allowed, false, row.signature);

      for (const table of APPLICATION_TABLES) {
        await assert.rejects(
          asServiceRole(db, (tx) => tx.query("select * from public." + table)),
          { code: "42501" },
        );
      }
      for (const sql of [
        "select * from public.get_public_payment_request('abcdefghijklmnop')",
        "select * from public.submit_payment_reference('abcdefghijklmnop','sandbox','SBX-001',100,'ETB',null,null)",
        "select * from public.review_payment_submission('44444444-4444-4444-8444-444444444444','manually_confirmed',null)",
        "select * from public.create_manual_transaction('income','Denied',100,'ETB',null,null)",
        "select * from public.confirm_receipt_fields('44444444-4444-4444-8444-444444444444',null,null,null,null)",
        "select * from public.record_receipt_extraction_result('44444444-4444-4444-8444-444444444444','needs_review',null,null,null,null)",
        "select * from public.verify_payment_submission_from_provider('sandbox','evt-denied','44444444-4444-4444-8444-444444444444',100,'ETB','settled',null,null)",
      ]) {
        await assert.rejects(
          asServiceRole(db, (tx) => tx.query(sql)),
          { code: "42501" },
          sql,
        );
      }

      const maintain = await db.query<{ allowed: boolean }>(
        "select has_table_privilege('service_role','public.profiles','MAINTAIN') as allowed",
      );
      assert.equal(maintain.rows[0]?.allowed, false);
      const publicAcls = await db.query(
        `select c.relname from pg_class c cross join lateral aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) acl
         where c.relnamespace = 'public'::regnamespace and c.relname = any($1::text[]) and acl.grantee = 0
         union all
         select p.proname from pg_proc p cross join lateral aclexplode(coalesce(p.proacl, acldefault('f',p.proowner))) acl
         where p.oid = any(select signature::regprocedure from unnest($2::text[]) signatures(signature)) and acl.grantee = 0`,
        [APPLICATION_TABLES, APPLICATION_FUNCTIONS],
      );
      assert.deepEqual(publicAcls.rows, []);

      await db.exec(fs.readFileSync("supabase/tests/private-storage.sql", "utf8"));
      const stored = await asServiceRole(db, async (tx) => {
        const inserted = await tx.query<{ id: string }>(
          "insert into storage.objects(bucket_id,name) values ('payment-evidence','requests/fictional/receipt.png') returning id",
        );
        await tx.query(
          "update storage.objects set name='requests/fictional/updated.png' where id=$1",
          [inserted.rows[0]!.id],
        );
        const selected = await tx.query<{ name: string }>(
          "select name from storage.objects where id=$1",
          [inserted.rows[0]!.id],
        );
        await tx.query("delete from storage.objects where id=$1", [inserted.rows[0]!.id]);
        const sequence = await tx.query<{ value: number }>(
          "select nextval('storage.test_object_sequence')::int as value",
        );
        const fn = await tx.query<{ name: string }>(
          "select storage.test_object_name('preserved') as name",
        );
        return { rows: selected.rows, sequence: sequence.rows[0]?.value, fn: fn.rows[0]?.name };
      });
      assert.deepEqual(stored, {
        rows: [{ name: "requests/fictional/updated.png" }],
        sequence: 1,
        fn: "preserved",
      });
      for (const role of ["anon", "authenticated"] as const) {
        const objects = await asRole(db, role, role === "authenticated" ? USER_A : null, (tx) =>
          tx.query("select * from storage.objects"),
        );
        assert.deepEqual(objects.rows, []);
        await assert.rejects(
          asRole(db, role, role === "authenticated" ? USER_A : null, (tx) =>
            tx.query(
              "insert into storage.objects(bucket_id,name) values ('payment-evidence','denied.png')",
            ),
          ),
          { code: "42501" },
        );
      }
    } finally {
      await db.close();
    }
  });

  it("service_role migration revokes re-granted provider verification and PUBLIC table privileges", async () => {
    const providerFn =
      "public.verify_payment_submission_from_provider(text,text,uuid,bigint,text,text,text,text)";
    let seededBefore = false;
    const db = await createTestDatabase(undefined, undefined, async (legacy) => {
      await legacy.exec(`
        create role acl_public_probe nologin noinherit;
        grant usage on schema public to acl_public_probe;
        grant all privileges on table public.provider_webhook_events to service_role;
        grant execute on function ${providerFn} to service_role;
        grant select on table public.provider_webhook_events to public;
      `);

      const serviceTableBefore = await legacy.query<{ privilege: string; allowed: boolean }>(
        `select privilege, has_table_privilege('service_role', 'public.provider_webhook_events', privilege) as allowed
         from unnest($1::text[]) privileges(privilege) order by privilege`,
        [TABLE_PRIVILEGES],
      );
      assert.equal(serviceTableBefore.rows.length, TABLE_PRIVILEGES.length);
      for (const row of serviceTableBefore.rows) {
        assert.equal(row.allowed, true, `expected pre-0010 service_role ${row.privilege}`);
      }

      const serviceFnBefore = await legacy.query<{ allowed: boolean }>(
        "select has_function_privilege('service_role', $1, 'EXECUTE') as allowed",
        [providerFn],
      );
      assert.equal(serviceFnBefore.rows[0]?.allowed, true);

      const publicProbeBefore = await legacy.query<{ allowed: boolean }>(
        "select has_table_privilege('acl_public_probe', 'public.provider_webhook_events', 'SELECT') as allowed",
      );
      assert.equal(publicProbeBefore.rows[0]?.allowed, true);

      const publicAclBefore = await legacy.query<{ privilege_type: string }>(
        `select acl.privilege_type
         from pg_class c
         cross join lateral aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) acl
         where c.oid = 'public.provider_webhook_events'::regclass and acl.grantee = 0`,
      );
      assert.ok(publicAclBefore.rows.some((row) => row.privilege_type === "SELECT"));
      seededBefore = true;
    });
    try {
      assert.equal(seededBefore, true);

      const serviceTableAfter = await db.query<{ privilege: string; allowed: boolean }>(
        `select privilege, has_table_privilege('service_role', 'public.provider_webhook_events', privilege) as allowed
         from unnest($1::text[]) privileges(privilege) order by privilege`,
        [TABLE_PRIVILEGES],
      );
      assert.equal(serviceTableAfter.rows.length, TABLE_PRIVILEGES.length);
      for (const row of serviceTableAfter.rows) {
        assert.equal(
          row.allowed,
          false,
          `expected post-0010 service_role ${row.privilege} revoked`,
        );
      }

      const serviceFnAfter = await db.query<{ allowed: boolean }>(
        "select has_function_privilege('service_role', $1, 'EXECUTE') as allowed",
        [providerFn],
      );
      assert.equal(serviceFnAfter.rows[0]?.allowed, false);

      const publicProbeAfter = await db.query<{ allowed: boolean }>(
        "select has_table_privilege('acl_public_probe', 'public.provider_webhook_events', 'SELECT') as allowed",
      );
      assert.equal(publicProbeAfter.rows[0]?.allowed, false);

      for (const role of ["anon", "authenticated"] as const) {
        const clientAfter = await db.query<{ allowed: boolean }>(
          "select has_table_privilege($1::name, 'public.provider_webhook_events', 'SELECT') as allowed",
          [role],
        );
        assert.equal(clientAfter.rows[0]?.allowed, false, `${role} must not inherit PUBLIC SELECT`);
      }

      const publicAclAfter = await db.query<{ privilege_type: string }>(
        `select acl.privilege_type
         from pg_class c
         cross join lateral aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) acl
         where c.oid = 'public.provider_webhook_events'::regclass and acl.grantee = 0`,
      );
      assert.deepEqual(publicAclAfter.rows, []);

      await assert.rejects(
        asServiceRole(db, (tx) => tx.query("select * from public.provider_webhook_events")),
        { code: "42501" },
      );
      await assert.rejects(
        asServiceRole(db, (tx) =>
          tx.query(
            "select * from public.verify_payment_submission_from_provider('sandbox','evt-denied','44444444-4444-4444-8444-444444444444',100,'ETB','settled',null,null)",
          ),
        ),
        { code: "42501" },
      );
      await assert.rejects(
        db.transaction(async (tx) => {
          await tx.exec("set local role acl_public_probe");
          return tx.query("select * from public.provider_webhook_events");
        }),
        { code: "42501" },
      );
    } finally {
      await db.close();
    }
  });

  it("service_role migration removes future postgres public defaults and global PUBLIC function EXECUTE", async () => {
    let checkedBaseline = false;
    const db = await createTestDatabase(undefined, undefined, async (legacy) => {
      await legacy.exec(`
        create schema acl_other;
        grant usage on schema acl_other to anon, authenticated, service_role;
        create role acl_public_probe nologin noinherit;
        create table public.acl_before(id integer);
        create sequence public.acl_before_seq;
        create function public.acl_before_fn() returns integer language sql as 'select 1';
        create function acl_other.acl_before_fn() returns integer language sql as 'select 1';
      `);
      const baseline = await legacy.query(
        `select
           has_table_privilege('service_role','public.acl_before','MAINTAIN') as maintain,
           has_sequence_privilege('service_role','public.acl_before_seq','USAGE,SELECT,UPDATE') as sequence,
           has_function_privilege('service_role','public.acl_before_fn()','EXECUTE') as schema_function,
           has_function_privilege('acl_public_probe','acl_other.acl_before_fn()','EXECUTE') as global_public_function`,
      );
      assert.deepEqual(baseline.rows, [
        { maintain: true, sequence: true, schema_function: true, global_public_function: true },
      ]);
      checkedBaseline = true;
    });
    try {
      assert.equal(checkedBaseline, true);
      await db.exec(`
        create table public.acl_after(id integer);
        create sequence public.acl_after_seq;
        create function public.acl_after_fn() returns integer language sql as 'select 1';
        create function acl_other.acl_after_fn() returns integer language sql as 'select 1';
      `);
      for (const role of ["service_role", "acl_public_probe"]) {
        for (const privilege of TABLE_PRIVILEGES) {
          const result = await db.query<{ allowed: boolean }>(
            "select has_table_privilege($1::name,'public.acl_after',$2) as allowed",
            [role, privilege],
          );
          assert.equal(result.rows[0]?.allowed, false, role + " " + privilege);
        }
        for (const privilege of ["SELECT", "USAGE", "UPDATE"]) {
          const result = await db.query<{ allowed: boolean }>(
            "select has_sequence_privilege($1::name,'public.acl_after_seq',$2) as allowed",
            [role, privilege],
          );
          assert.equal(result.rows[0]?.allowed, false, role + " sequence " + privilege);
        }
        for (const fn of ["public.acl_after_fn()", "acl_other.acl_after_fn()"]) {
          const result = await db.query<{ allowed: boolean }>(
            "select has_function_privilege($1::name,$2,'EXECUTE') as allowed",
            [role, fn],
          );
          assert.equal(result.rows[0]?.allowed, false, role + " " + fn);
        }
      }
      for (const role of ["anon", "authenticated"]) {
        const client = await db.query(
          `select has_table_privilege($1::name,'public.acl_after','MAINTAIN') as maintain,
            has_sequence_privilege($1::name,'public.acl_after_seq','USAGE') as sequence,
            has_function_privilege($1::name,'public.acl_after_fn()','EXECUTE') as function`,
          [role],
        );
        assert.deepEqual(client.rows, [{ maintain: true, sequence: true, function: true }]);
      }
      // Existing non-application objects keep their explicit grants; only defaults change.
      const existing = await db.query(
        "select has_table_privilege('service_role','public.acl_before','MAINTAIN') as maintain, has_function_privilege('acl_public_probe','acl_other.acl_before_fn()','EXECUTE') as global_public_function",
      );
      assert.deepEqual(existing.rows, [{ maintain: true, global_public_function: true }]);
      await db.exec(`set role supabase_storage_admin;
        create table storage.acl_after(id integer);
        create sequence storage.acl_after_seq;
        create function storage.acl_after_fn() returns integer language sql as 'select 1';
        reset role;`);
      const storage = await db.query(
        `select has_table_privilege('service_role','storage.acl_after','MAINTAIN') as maintain,
          has_sequence_privilege('service_role','storage.acl_after_seq','USAGE') as sequence,
          has_function_privilege('service_role','storage.acl_after_fn()','EXECUTE') as function`,
      );
      assert.deepEqual(storage.rows, [{ maintain: true, sequence: true, function: true }]);
    } finally {
      await db.close();
    }
  });

  it("upgrades a populated Phase 1A schema without losing requests, ledger values or tenant isolation", async () => {
    const legacyOwner = "99999999-9999-4999-8999-999999999999";
    let merchantId = "";
    let requestId = "";
    const db = await createTestDatabase(async (legacy) => {
      await legacy.query("insert into auth.users (id, email) values ($1, 'upgrade@example.test')", [
        legacyOwner,
      ]);
      await seedProfile(legacy, legacyOwner, "Fictional upgrade owner");
      merchantId = await seedMerchant(legacy, legacyOwner, "Fictional upgrade shop");
      const request = await legacy.query<{ id: string }>(
        "insert into public.payment_requests (merchant_id, description, amount_minor, currency, created_by) values ($1, 'Existing request', 12501, 'ETB', $2) returning id",
        [merchantId, legacyOwner],
      );
      requestId = request.rows[0]!.id;
      await legacy.query(
        "insert into public.transactions (merchant_id, owner_user_id, transaction_type, description, amount_minor, currency, occurred_at, source) values ($1, $2, 'income', 'Existing sale', 12501, 'ETB', '2026-01-01T00:00:00Z', 'manual')",
        [merchantId, legacyOwner],
      );
    });
    try {
      const rows = await asUser(db, legacyOwner, (tx) =>
        tx.query<{ status: string; amount: string }>(
          "select status, amount_minor::text as amount from public.payment_requests where id = $1",
          [requestId],
        ),
      );
      assert.deepEqual(rows.rows, [{ status: "created", amount: "12501" }]);
      const sub = await submitAs(db, null, {
        publicCode: (
          await db.query<{ public_code: string }>(
            "select public_code from public.payment_requests where id = $1",
            [requestId],
          )
        ).rows[0]!.public_code,
        provider: "Fictional",
        reference: "UPGRADE-001",
        amountMinor: 12501,
      });
      assert.equal(sub.status, "pending_review");
      await reviewAs(db, legacyOwner, sub.submission_id, "manually_confirmed");
      const total = await asUser(db, legacyOwner, (tx) =>
        tx.query<{ amount: string; count: number }>(
          "select sum(amount_minor)::text as amount, count(*)::int as count from public.transactions where merchant_id = $1",
          [merchantId],
        ),
      );
      assert.deepEqual(total.rows, [{ amount: "25002", count: 2 }]);
      const other = await asUser(db, USER_B, (tx) =>
        tx.query("select id from public.transactions where merchant_id = $1", [merchantId]),
      );
      assert.equal(other.rows.length, 0);
    } finally {
      await db.close();
    }
  });

  it("preserves merchant isolation and exact income through evidence and review retries", async () => {
    await withDatabase(async (db) => {
      await db.exec(fs.readFileSync("supabase/tests/payment-integrity.sql", "utf8"));
    });
  });

  it("enables RLS everywhere and applies least-privilege financial policies and grants", async () => {
    await withDatabase(async (db) => {
      const tables = ["profiles", "merchants", ...FINANCIAL_TABLES];
      const rlsRows = await db.query<{ relname: string; relrowsecurity: boolean }>(
        `select relname, relrowsecurity
         from pg_class
         where relnamespace = 'public'::regnamespace and relkind = 'r'`,
      );
      const rlsByTable = new Map(rlsRows.rows.map((row) => [row.relname, row.relrowsecurity]));
      for (const table of tables) {
        assert.equal(rlsByTable.get(table), true, `${table} must have RLS enabled`);
      }

      const policyRows = await db.query<PolicyRow>(
        `select tablename, policyname, cmd, roles, qual, with_check
         from pg_catalog.pg_policies
         where schemaname = 'public'
         order by tablename, policyname`,
      );

      const policiesFor = (table: string) =>
        policyRows.rows.filter((row) => row.tablename === table);

      const profilePolicies = policiesFor("profiles");
      assert.equal(profilePolicies.length, 3);
      for (const policy of profilePolicies) {
        const roles = Array.isArray(policy.roles) ? policy.roles : [policy.roles];
        assert.ok(
          roles.includes("authenticated"),
          `${policy.policyname} should target authenticated only`,
        );
        assert.ok(!roles.includes("anon"), `${policy.policyname} must not target anon`);
        assert.ok(!roles.includes("public"), `${policy.policyname} must not target public`);
        assert.ok(
          (policy.qual ?? "").includes("auth.uid()") ||
            (policy.with_check ?? "").includes("auth.uid()"),
        );
      }

      const profileInsert = profilePolicies.find((policy) => policy.cmd === "INSERT");
      assert.ok(profileInsert?.with_check);
      assert.match(profileInsert.with_check, /auth\.uid\(\)/);
      assert.match(profileInsert.with_check, /role/i);
      assert.match(profileInsert.with_check, /customer/i);

      const profileUpdate = profilePolicies.find((policy) => policy.cmd === "UPDATE");
      assert.ok(profileUpdate?.qual);
      assert.ok(profileUpdate?.with_check);
      assert.match(profileUpdate.qual, /auth\.uid\(\)/);
      assert.match(profileUpdate.with_check, /auth\.uid\(\)/);
      assert.match(profileUpdate.with_check, /customer/i);

      const merchantPolicies = policiesFor("merchants");
      assert.equal(merchantPolicies.length, 3);
      for (const policy of merchantPolicies) {
        const roles = Array.isArray(policy.roles) ? policy.roles : [policy.roles];
        assert.ok(roles.includes("authenticated"));
        assert.ok(!roles.includes("anon"));
        assert.ok(!roles.includes("public"));
      }

      const merchantSelect = merchantPolicies.find((policy) => policy.cmd === "SELECT");
      assert.match(merchantSelect?.qual ?? "", /owner_user_id/i);
      assert.match(merchantSelect?.qual ?? "", /auth\.uid\(\)/);

      const merchantInsert = merchantPolicies.find((policy) => policy.cmd === "INSERT");
      assert.match(merchantInsert?.with_check ?? "", /owner_user_id/i);
      assert.match(merchantInsert?.with_check ?? "", /auth\.uid\(\)/);

      const merchantUpdate = merchantPolicies.find((policy) => policy.cmd === "UPDATE");
      assert.match(merchantUpdate?.qual ?? "", /owner_user_id/i);
      assert.match(merchantUpdate?.qual ?? "", /auth\.uid\(\)/);
      assert.match(merchantUpdate?.with_check ?? "", /owner_user_id/i);
      assert.match(merchantUpdate?.with_check ?? "", /auth\.uid\(\)/);

      // Financial-table policies: payment_requests and receipts have SELECT +
      // INSERT; payment_submissions, transactions and audit_events have SELECT only.
      assert.deepEqual(
        policiesFor("payment_requests")
          .map((policy) => policy.cmd)
          .sort(),
        ["INSERT", "SELECT"],
      );
      assert.deepEqual(
        policiesFor("receipts")
          .map((policy) => policy.cmd)
          .sort(),
        ["INSERT", "SELECT"],
      );
      for (const table of ["payment_submissions", "transactions", "audit_events"] as const) {
        assert.deepEqual(
          policiesFor(table).map((policy) => policy.cmd),
          ["SELECT"],
          `${table} must only have a SELECT policy`,
        );
      }

      // Every financial policy targets authenticated only and scopes access
      // through merchants.owner_user_id = auth.uid().
      for (const table of FINANCIAL_TABLES) {
        for (const policy of policiesFor(table)) {
          const roles = Array.isArray(policy.roles) ? policy.roles : [policy.roles];
          assert.ok(
            roles.includes("authenticated"),
            `${policy.policyname} should target authenticated`,
          );
          assert.ok(!roles.includes("anon"), `${policy.policyname} must not target anon`);
          assert.ok(!roles.includes("public"), `${policy.policyname} must not target public`);
          const expression = `${policy.qual ?? ""} ${policy.with_check ?? ""}`;
          assert.match(
            expression,
            /owner_user_id/i,
            `${policy.policyname} must check merchant ownership`,
          );
          assert.match(expression, /auth\.uid\(\)/, `${policy.policyname} must bind to auth.uid()`);
        }
      }

      // anon has no table privileges at all on financial tables.
      const anonPrivileges = await db.query<{
        table_name: string;
        role_name: string;
        privilege: string;
      }>(
        `select t.table_name, r.role_name, p.privilege
         from (values
           ('payment_requests'),
           ('payment_submissions'),
           ('receipts'),
           ('transactions'),
           ('audit_events')
         ) as t(table_name)
         cross join (values ('anon')) as r(role_name)
         cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) as p(privilege)
         where has_table_privilege(r.role_name, format('public.%I', t.table_name), p.privilege)`,
      );
      assert.deepEqual(anonPrivileges.rows, []);

      // authenticated gets only the minimum table-level privileges: SELECT on
      // the readable financial tables. INSERT on payment_requests is granted
      // column-by-column (checked below), not at table level.
      const authPrivileges = await db.query<{ table_name: string; privilege: string }>(
        `select t.table_name, p.privilege
         from (values
           ('payment_requests'),
           ('payment_submissions'),
           ('receipts'),
           ('transactions'),
           ('audit_events')
         ) as t(table_name)
         cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) as p(privilege)
         where has_table_privilege('authenticated', format('public.%I', t.table_name), p.privilege)
         order by t.table_name, p.privilege`,
      );
      assert.deepEqual(authPrivileges.rows, [
        { table_name: "audit_events", privilege: "SELECT" },
        { table_name: "payment_requests", privilege: "SELECT" },
        { table_name: "payment_submissions", privilege: "SELECT" },
        { table_name: "receipts", privilege: "SELECT" },
        { table_name: "transactions", privilege: "SELECT" },
      ]);

      // Payment request inserts cannot choose status or public_code.
      const requestColumnPrivileges = await db.query<{
        can_insert_status: boolean;
        can_insert_public_code: boolean;
        can_insert_created_by: boolean;
        can_insert_merchant_id: boolean;
      }>(
        `select
           has_column_privilege('authenticated', 'public.payment_requests', 'status', 'INSERT') as can_insert_status,
           has_column_privilege('authenticated', 'public.payment_requests', 'public_code', 'INSERT') as can_insert_public_code,
           has_column_privilege('authenticated', 'public.payment_requests', 'created_by', 'INSERT') as can_insert_created_by,
           has_column_privilege('authenticated', 'public.payment_requests', 'merchant_id', 'INSERT') as can_insert_merchant_id`,
      );
      assert.deepEqual(requestColumnPrivileges.rows[0], {
        can_insert_status: false,
        can_insert_public_code: false,
        can_insert_created_by: true,
        can_insert_merchant_id: true,
      });

      // Receipt inserts cannot choose extraction_status directly.
      const receiptColumnPrivileges = await db.query<{
        can_insert_status: boolean;
        can_insert_merchant_id: boolean;
        can_insert_owner_user_id: boolean;
        can_insert_storage_path: boolean;
      }>(
        `select
           has_column_privilege('authenticated', 'public.receipts', 'extraction_status', 'INSERT') as can_insert_status,
           has_column_privilege('authenticated', 'public.receipts', 'merchant_id', 'INSERT') as can_insert_merchant_id,
           has_column_privilege('authenticated', 'public.receipts', 'owner_user_id', 'INSERT') as can_insert_owner_user_id,
           has_column_privilege('authenticated', 'public.receipts', 'storage_object_path', 'INSERT') as can_insert_storage_path`,
      );
      assert.deepEqual(receiptColumnPrivileges.rows[0], {
        can_insert_status: false,
        can_insert_merchant_id: true,
        can_insert_owner_user_id: true,
        can_insert_storage_path: true,
      });

      // Function execution privileges: public lookup/submission for both
      // roles; merchant review, manual transactions, and receipt confirmation
      // for authenticated only.
      const functionPrivileges = await db.query<{
        anon_lookup: boolean;
        anon_submit: boolean;
        anon_review: boolean;
        anon_manual_tx: boolean;
        anon_confirm_receipt: boolean;
        anon_extract_receipt: boolean;
        auth_lookup: boolean;
        auth_submit: boolean;
        auth_review: boolean;
        auth_manual_tx: boolean;
        auth_confirm_receipt: boolean;
        auth_extract_receipt: boolean;
        old_submit_exists: boolean;
      }>(
        `select
           has_function_privilege('anon', 'public.get_public_payment_request(text)', 'EXECUTE') as anon_lookup,
           has_function_privilege('anon', 'public.submit_payment_reference(text,text,text,bigint,text,text,text)', 'EXECUTE') as anon_submit,
           has_function_privilege('anon', 'public.review_payment_submission(uuid,text,text)', 'EXECUTE') as anon_review,
           has_function_privilege('anon', 'public.create_manual_transaction(text,text,bigint,text,text,timestamptz)', 'EXECUTE') as anon_manual_tx,
           has_function_privilege('anon', 'public.confirm_receipt_fields(uuid,text,date,bigint,text)', 'EXECUTE') as anon_confirm_receipt,
           has_function_privilege('anon', 'public.record_receipt_extraction_result(uuid,text,text,date,bigint,text)', 'EXECUTE') as anon_extract_receipt,
           has_function_privilege('authenticated', 'public.get_public_payment_request(text)', 'EXECUTE') as auth_lookup,
           has_function_privilege('authenticated', 'public.submit_payment_reference(text,text,text,bigint,text,text,text)', 'EXECUTE') as auth_submit,
           has_function_privilege('authenticated', 'public.review_payment_submission(uuid,text,text)', 'EXECUTE') as auth_review,
           has_function_privilege('authenticated', 'public.create_manual_transaction(text,text,bigint,text,text,timestamptz)', 'EXECUTE') as auth_manual_tx,
           has_function_privilege('authenticated', 'public.confirm_receipt_fields(uuid,text,date,bigint,text)', 'EXECUTE') as auth_confirm_receipt,
           has_function_privilege('authenticated', 'public.record_receipt_extraction_result(uuid,text,text,date,bigint,text)', 'EXECUTE') as auth_extract_receipt,
           (to_regprocedure('public.submit_payment_reference(text,text,text,bigint,text,text)') is not null) as old_submit_exists`,
      );
      assert.deepEqual(functionPrivileges.rows[0], {
        anon_lookup: true,
        anon_submit: true,
        anon_review: false,
        anon_manual_tx: false,
        anon_confirm_receipt: false,
        anon_extract_receipt: false,
        auth_lookup: true,
        auth_submit: true,
        auth_review: true,
        auth_manual_tx: true,
        auth_confirm_receipt: true,
        auth_extract_receipt: true,
        old_submit_exists: false,
      });
    });
  });

  it("profiles: creates idempotently, blocks self-promotion, and isolates users A and B", async () => {
    await withDatabase(async (db) => {
      await expectReject(
        asAnon(db, (tx) => tx.query("select * from public.profiles")),
        /permission denied/i,
      );
      await expectReject(
        asAnon(db, (tx) =>
          tx.query("insert into public.profiles (id, display_name) values ($1, $2)", [
            USER_A,
            "Anon",
          ]),
        ),
        /permission denied/i,
      );

      const inserted = await asUser(db, USER_A, (tx) =>
        tx.query<{ id: string; role: string; display_name: string }>(
          "insert into public.profiles (id, display_name) values ($1, $2) returning id, display_name, role",
          [USER_A, "Alice"],
        ),
      );
      assert.equal(inserted.rows[0]?.id, USER_A);
      assert.equal(inserted.rows[0]?.role, "customer");

      // Verify column-level privileges: role stays ungranted; id is granted on
      // UPDATE only so PostgREST merge-upsert (`SET id = EXCLUDED.id`) works
      // while RLS keeps id bound to auth.uid().
      const profileColPrivs = await db.query<{
        can_insert_id: boolean;
        can_update_id: boolean;
        can_insert_role: boolean;
        can_update_role: boolean;
      }>(
        `select
           has_column_privilege('authenticated', 'public.profiles', 'id', 'INSERT') as can_insert_id,
           has_column_privilege('authenticated', 'public.profiles', 'id', 'UPDATE') as can_update_id,
           has_column_privilege('authenticated', 'public.profiles', 'role', 'INSERT') as can_insert_role,
           has_column_privilege('authenticated', 'public.profiles', 'role', 'UPDATE') as can_update_role`,
      );
      assert.deepEqual(profileColPrivs.rows[0], {
        can_insert_id: true,
        can_update_id: true,
        can_insert_role: false,
        can_update_role: false,
      });

      // PostgreSQL permits conflict updates when only granted columns are assigned.
      // Must succeed for both initial insert and subsequent conflict update.
      for (const displayName of ["Alice", "Alice Updated"]) {
        const upsert = await asUser(db, USER_A, (tx) =>
          tx.query<{ id: string; display_name: string; role: string }>(
            `insert into public.profiles (id, display_name, updated_at)
             values ($1, $2, now())
             on conflict (id) do update
             set id = excluded.id,
                 display_name = excluded.display_name,
                 updated_at = excluded.updated_at
             returning id, display_name, role`,
            [USER_A, displayName],
          ),
        );
        assert.equal(upsert.rows.length, 1);
        assert.equal(upsert.rows[0]?.id, USER_A);
        assert.equal(upsert.rows[0]?.display_name, displayName);
        assert.equal(upsert.rows[0]?.role, "customer");
      }

      const countA = await asUser(db, USER_A, (tx) =>
        tx.query<{ count: string }>("select count(*)::text as count from public.profiles"),
      );
      assert.equal(countA.rows[0]?.count, "1");

      // Changing own profile id to another user's identity is rejected by RLS.
      await expectReject(
        asUser(db, USER_A, (tx) =>
          tx.query("update public.profiles set id = $1 where id = $2", [USER_B, USER_A]),
        ),
        /row-level security/i,
      );
      const idAfterAttempt = await asUser(db, USER_A, (tx) =>
        tx.query<{ id: string }>("select id from public.profiles"),
      );
      assert.deepEqual(
        idAfterAttempt.rows.map((row) => row.id),
        [USER_A],
      );

      // PostgREST merge-upsert targeting another user's id is rejected by RLS.
      await expectReject(
        asUser(db, USER_A, (tx) =>
          tx.query(
            `insert into public.profiles (id, display_name, updated_at)
             values ($1, $2, now())
             on conflict (id) do update
             set id = excluded.id,
                 display_name = excluded.display_name,
                 updated_at = excluded.updated_at`,
            [USER_B, "Spoofed Bob"],
          ),
        ),
        /row-level security/i,
      );

      // Plain duplicate insert violates the primary key; the app handles this
      // as an idempotent conflict via upsert on id.
      await expectReject(
        asUser(db, USER_A, (tx) =>
          tx.query("insert into public.profiles (id, display_name) values ($1, $2)", [
            USER_A,
            "Duplicate",
          ]),
        ),
        /duplicate key|unique constraint/i,
      );

      // Cannot self-promote via insert or update.
      await expectReject(
        asUser(db, USER_C, (tx) =>
          tx.query(
            "insert into public.profiles (id, display_name, role) values ($1, $2, 'merchant')",
            [USER_C, "Carol"],
          ),
        ),
        /permission denied/i,
      );
      await expectReject(
        asUser(db, USER_A, (tx) =>
          tx.query("update public.profiles set role = 'merchant' where id = $1", [USER_A]),
        ),
        /permission denied/i,
      );
      await expectReject(
        asUser(db, USER_A, (tx) =>
          tx.query("update public.profiles set role = 'admin' where id = $1", [USER_A]),
        ),
        /permission denied/i,
      );

      // Verify first-time own-profile creation via the complete PostgREST
      // merge-upsert succeeds for a brand-new user (no pre-existing row).
      const firstUpsertC = await asUser(db, USER_C, (tx) =>
        tx.query<{ id: string; display_name: string; role: string }>(
          `insert into public.profiles (id, display_name, updated_at)
           values ($1, $2, now())
           on conflict (id) do update
           set id = excluded.id,
               display_name = excluded.display_name,
               updated_at = excluded.updated_at
           returning id, display_name, role`,
          [USER_C, "Carol Initial"],
        ),
      );
      assert.equal(firstUpsertC.rows.length, 1);
      assert.equal(firstUpsertC.rows[0]?.id, USER_C);
      assert.equal(firstUpsertC.rows[0]?.display_name, "Carol Initial");
      assert.equal(firstUpsertC.rows[0]?.role, "customer");

      // Own display_name update succeeds and role remains customer.
      const updated = await asUser(db, USER_A, (tx) =>
        tx.query<{ display_name: string; role: string }>(
          "update public.profiles set display_name = $1, updated_at = now() where id = $2 returning display_name, role",
          ["Alice Final", USER_A],
        ),
      );
      assert.equal(updated.rows[0]?.display_name, "Alice Final");
      assert.equal(updated.rows[0]?.role, "customer");

      // Cannot create a profile row for another user.
      await expectReject(
        asUser(db, USER_A, (tx) =>
          tx.query("insert into public.profiles (id, display_name) values ($1, $2)", [
            USER_B,
            "Fake Bob",
          ]),
        ),
        /row-level security/i,
      );

      // User B creates their own profile.
      await asUser(db, USER_B, (tx) =>
        tx.query("insert into public.profiles (id, display_name) values ($1, $2)", [USER_B, "Bob"]),
      );

      // User A sees only their own profile (even without a WHERE filter).
      const listA = await asUser(db, USER_A, (tx) =>
        tx.query<{ id: string }>("select id from public.profiles order by id"),
      );
      assert.deepEqual(
        listA.rows.map((row) => row.id),
        [USER_A],
      );

      const readB = await asUser(db, USER_A, (tx) =>
        tx.query("select id from public.profiles where id = $1", [USER_B]),
      );
      assert.equal(readB.rows.length, 0);

      // User A cannot update User B's profile; B's row is unchanged.
      const updateB = await asUser(db, USER_A, (tx) =>
        tx.query("update public.profiles set display_name = 'Hacked' where id = $1 returning id", [
          USER_B,
        ]),
      );
      assert.equal(updateB.rows.length, 0);

      const bProfile = await asUser(db, USER_B, (tx) =>
        tx.query<{ display_name: string }>(
          "select display_name from public.profiles where id = $1",
          [USER_B],
        ),
      );
      assert.equal(bProfile.rows[0]?.display_name, "Bob");
    });
  });

  it("merchants: enforces owner-only reads/updates, owner insert binding, and prevents owner transfer", async () => {
    await withDatabase(async (db) => {
      await seedProfile(db, USER_A, "Alice");
      await seedProfile(db, USER_B, "Bob");

      await expectReject(
        asAnon(db, (tx) => tx.query("select * from public.merchants")),
        /permission denied/i,
      );
      await expectReject(
        asAnon(db, (tx) =>
          tx.query("insert into public.merchants (owner_user_id, display_name) values ($1, $2)", [
            USER_A,
            "Anon Shop",
          ]),
        ),
        /permission denied/i,
      );

      const insertedA = await asUser(db, USER_A, (tx) =>
        tx.query<{
          id: string;
          owner_user_id: string;
          display_name: string;
          business_type: string | null;
        }>(
          `insert into public.merchants (owner_user_id, display_name, business_type)
           values ($1, $2, $3)
           returning id, owner_user_id, display_name, business_type`,
          [USER_A, "Alice Shop", "Cafe"],
        ),
      );
      assert.equal(insertedA.rows.length, 1);
      assert.equal(insertedA.rows[0]?.owner_user_id, USER_A);
      const merchantA = insertedA.rows[0]?.id;
      assert.ok(merchantA);

      // One workspace per owner: duplicate onboarding insert is rejected.
      await expectReject(
        asUser(db, USER_A, (tx) =>
          tx.query("insert into public.merchants (owner_user_id, display_name) values ($1, $2)", [
            USER_A,
            "Duplicate Shop",
          ]),
        ),
        /duplicate key|unique constraint/i,
      );

      // User A cannot create a merchant owned by User B.
      await expectReject(
        asUser(db, USER_A, (tx) =>
          tx.query("insert into public.merchants (owner_user_id, display_name) values ($1, $2)", [
            USER_B,
            "Fake Bob Shop",
          ]),
        ),
        /row-level security/i,
      );

      // User B can create their own merchant workspace.
      const insertedB = await asUser(db, USER_B, (tx) =>
        tx.query<{ id: string }>(
          "insert into public.merchants (owner_user_id, display_name, business_type) values ($1, $2, $3) returning id",
          [USER_B, "Bob Shop", "Stationery"],
        ),
      );
      const merchantB = insertedB.rows[0]?.id;
      assert.ok(merchantB);

      // User A only sees their own merchant row.
      const listA = await asUser(db, USER_A, (tx) =>
        tx.query<{ id: string }>("select id from public.merchants order by id"),
      );
      assert.deepEqual(
        listA.rows.map((row) => row.id),
        [merchantA],
      );
      const readB = await asUser(db, USER_A, (tx) =>
        tx.query("select id from public.merchants where id = $1", [merchantB]),
      );
      assert.equal(readB.rows.length, 0);

      // Owner can update their own workspace fields.
      const updateOwn = await asUser(db, USER_A, (tx) =>
        tx.query<{ display_name: string; business_type: string | null }>(
          `update public.merchants
           set display_name = $1, business_type = $2, updated_at = now()
           where id = $3
           returning display_name, business_type`,
          ["Alice Shop Updated", "Printing", merchantA],
        ),
      );
      assert.equal(updateOwn.rows[0]?.display_name, "Alice Shop Updated");
      assert.equal(updateOwn.rows[0]?.business_type, "Printing");

      // User A cannot update User B's workspace.
      const updateOther = await asUser(db, USER_A, (tx) =>
        tx.query("update public.merchants set display_name = 'Hacked' where id = $1 returning id", [
          merchantB,
        ]),
      );
      assert.equal(updateOther.rows.length, 0);
      const merchantBAfter = await asUser(db, USER_B, (tx) =>
        tx.query<{ display_name: string }>(
          "select display_name from public.merchants where id = $1",
          [merchantB],
        ),
      );
      assert.equal(merchantBAfter.rows[0]?.display_name, "Bob Shop");

      // User A cannot transfer ownership of their own workspace to User B.
      await expectReject(
        asUser(db, USER_A, (tx) =>
          tx.query("update public.merchants set owner_user_id = $1 where id = $2", [
            USER_B,
            merchantA,
          ]),
        ),
        /permission denied|row-level security/i,
      );
      const ownerAfter = await asUser(db, USER_A, (tx) =>
        tx.query<{ owner_user_id: string }>(
          "select owner_user_id from public.merchants where id = $1",
          [merchantA],
        ),
      );
      assert.equal(ownerAfter.rows[0]?.owner_user_id, USER_A);

      // Deleting workspaces is not permitted for client roles in Phase 1A.
      await expectReject(
        asUser(db, USER_A, (tx) =>
          tx.query("delete from public.merchants where id = $1", [merchantA]),
        ),
        /permission denied/i,
      );
    });
  });

  it("denies anon direct financial access and blocks client writes to immutable financial data", async () => {
    await withDatabase(async (db) => {
      for (const table of FINANCIAL_TABLES) {
        await expectReject(
          asAnon(db, (tx) => tx.query(`select * from public.${table} limit 1`)),
          /permission denied/i,
        );
        await expectReject(
          asAnon(db, (tx) =>
            tx.query(`insert into public.${table} (id) values (gen_random_uuid())`),
          ),
          /permission denied/i,
        );
        await expectReject(
          asAnon(db, (tx) => tx.query(`update public.${table} set id = id where false`)),
          /permission denied/i,
        );
        await expectReject(
          asAnon(db, (tx) => tx.query(`delete from public.${table} where false`)),
          /permission denied/i,
        );
      }

      // anon cannot call the merchant-only review function.
      await expectReject(
        asAnon(db, (tx) =>
          tx.query("select * from public.review_payment_submission($1, $2, $3)", [
            "00000000-0000-4000-8000-000000000000",
            "manually_confirmed",
            null,
          ]),
        ),
        /permission denied/i,
      );

      // authenticated: no UPDATE/DELETE on any financial table.
      for (const table of FINANCIAL_TABLES) {
        await expectReject(
          asUser(db, USER_A, (tx) => tx.query(`update public.${table} set id = id where false`)),
          /permission denied/i,
        );
        await expectReject(
          asUser(db, USER_A, (tx) => tx.query(`delete from public.${table} where false`)),
          /permission denied/i,
        );
      }

      // authenticated: audit_events and transactions are append-only via
      // workflow functions; payment_submissions are written by the submission
      // function only.
      for (const table of ["payment_submissions", "transactions", "audit_events"] as const) {
        await expectReject(
          asUser(db, USER_A, (tx) =>
            tx.query(`insert into public.${table} (id) values (gen_random_uuid())`),
          ),
          /permission denied/i,
        );
      }

      // Granted SELECTs are readable but RLS hides every row for a user who
      // owns no merchant data.
      for (const table of FINANCIAL_TABLES) {
        const result = await asUser(db, USER_A, (tx) => tx.query(`select * from public.${table}`));
        assert.equal(result.rows.length, 0, `${table} should expose no rows to an unrelated user`);
      }

      // anon cannot call the Milestone 3A authenticated RPCs.
      await expectReject(
        asAnon(db, (tx) =>
          tx.query(
            "select * from public.create_manual_transaction('income', 'Test', 100, 'ETB', null, null)",
          ),
        ),
        /permission denied/i,
      );
      await expectReject(
        asAnon(db, (tx) =>
          tx.query(
            "select * from public.confirm_receipt_fields($1, 'Shop', '2026-01-01', 100, 'ETB')",
            ["00000000-0000-4000-8000-000000000000"],
          ),
        ),
        /permission denied/i,
      );
    });
  });

  it("merchants: financial tables isolate cross-merchant data and binds payment request inserts to the owner", async () => {
    await withDatabase(async (db) => {
      await seedProfile(db, USER_A, "Alice");
      await seedProfile(db, USER_B, "Bob");
      await seedProfile(db, USER_C, "Carol");
      const merchantA = await seedMerchant(db, USER_A, "Alice Shop");
      const merchantB = await seedMerchant(db, USER_B, "Bob Shop");

      const requestA = await createPaymentRequest(db, USER_A, merchantA, {
        description: "Alice request",
      });
      assert.equal(requestA.status, "created");
      assert.match(requestA.public_code, /^[0-9a-f]{32}$/);
      const requestB = await createPaymentRequest(db, USER_B, merchantB, {
        description: "Bob request",
        amountMinor: 9900,
      });

      // A cannot create a request for B's merchant or with a spoofed created_by.
      await expectReject(
        asUser(db, USER_A, (tx) =>
          tx.query(
            `insert into public.payment_requests (merchant_id, description, amount_minor, currency, created_by)
             values ($1, 'Spoof', 100, 'ETB', $2)`,
            [merchantB, USER_A],
          ),
        ),
        /row-level security/i,
      );
      await expectReject(
        asUser(db, USER_A, (tx) =>
          tx.query(
            `insert into public.payment_requests (merchant_id, description, amount_minor, currency, created_by)
             values ($1, 'Spoof', 100, 'ETB', $2)`,
            [merchantA, USER_B],
          ),
        ),
        /row-level security/i,
      );

      // Status and public_code are not client-writable columns.
      await expectReject(
        asUser(db, USER_A, (tx) =>
          tx.query(
            `insert into public.payment_requests (merchant_id, description, amount_minor, currency, created_by, status)
             values ($1, 'Pre-verified', 100, 'ETB', $2, 'verified')`,
            [merchantA, USER_A],
          ),
        ),
        /permission denied/i,
      );
      await expectReject(
        asUser(db, USER_A, (tx) =>
          tx.query(
            `insert into public.payment_requests (merchant_id, description, amount_minor, currency, created_by, public_code)
             values ($1, 'Guessable', 100, 'ETB', $2, 'code-123')`,
            [merchantA, USER_A],
          ),
        ),
        /permission denied/i,
      );

      // Each merchant sees only their own requests.
      const listA = await asUser(db, USER_A, (tx) =>
        tx.query<{ id: string }>("select id from public.payment_requests order by id"),
      );
      assert.deepEqual(
        listA.rows.map((row) => row.id),
        [requestA.id],
      );
      const readB = await asUser(db, USER_A, (tx) =>
        tx.query("select id from public.payment_requests where id = $1", [requestB.id]),
      );
      assert.equal(readB.rows.length, 0);

      // Submissions and manual confirmations for both merchants.
      const subA = await submitAs(db, null, {
        publicCode: requestA.public_code,
        provider: "telebirr",
        reference: "ISO-A-001",
        amountMinor: 12500,
      });
      const subB = await submitAs(db, null, {
        publicCode: requestB.public_code,
        provider: "telebirr",
        reference: "ISO-B-001",
        amountMinor: 9900,
      });
      const confirmA = await reviewAs(db, USER_A, subA.submission_id, "manually_confirmed");
      const confirmB = await reviewAs(db, USER_B, subB.submission_id, "manually_confirmed");
      assert.ok(confirmA.transaction_id);
      assert.ok(confirmB.transaction_id);

      // A sees only own rows across all four financial tables.
      const reqRowsA = await asUser(db, USER_A, (tx) =>
        tx.query<{ id: string }>("select id from public.payment_requests"),
      );
      assert.deepEqual(
        reqRowsA.rows.map((row) => row.id),
        [requestA.id],
      );
      const subRowsA = await asUser(db, USER_A, (tx) =>
        tx.query<{ id: string }>("select id from public.payment_submissions"),
      );
      assert.deepEqual(
        subRowsA.rows.map((row) => row.id),
        [subA.submission_id],
      );
      const txRowsA = await asUser(db, USER_A, (tx) =>
        tx.query<{ id: string }>("select id from public.transactions"),
      );
      assert.deepEqual(
        txRowsA.rows.map((row) => row.id),
        [confirmA.transaction_id],
      );
      const auditRowsA = await asUser(db, USER_A, (tx) =>
        tx.query<{ merchant_id: string; entity_id: string }>(
          "select merchant_id, entity_id from public.audit_events order by created_at",
        ),
      );
      assert.ok(auditRowsA.rows.length >= 2);
      for (const row of auditRowsA.rows) {
        assert.equal(row.merchant_id, merchantA);
        assert.equal(row.entity_id, subA.submission_id);
      }
      const auditRowsB = await asUser(db, USER_B, (tx) =>
        tx.query<{ merchant_id: string; entity_id: string }>(
          "select merchant_id, entity_id from public.audit_events",
        ),
      );
      assert.ok(auditRowsB.rows.length >= 2);
      for (const row of auditRowsB.rows) {
        assert.equal(row.merchant_id, merchantB);
        assert.equal(row.entity_id, subB.submission_id);
      }

      // Explicit cross-merchant ids return nothing.
      for (const [table, otherId] of [
        ["payment_requests", requestB.id],
        ["payment_submissions", subB.submission_id],
        ["transactions", confirmB.transaction_id],
      ] as const) {
        const res = await asUser(db, USER_A, (tx) =>
          tx.query(`select id from public.${table} where id = $1`, [otherId]),
        );
        assert.equal(res.rows.length, 0, `A must not read B's ${table} row`);
      }

      // A signed-in customer can submit and read only their own submission.
      const requestC = await createPaymentRequest(db, USER_A, merchantA, {
        description: "Carol order",
      });
      const subC = await submitAs(db, USER_C, {
        publicCode: requestC.public_code,
        provider: "telebirr",
        reference: "ISO-C-001",
        amountMinor: 12500,
      });
      const storedC = await db.query<{ customer_user_id: string | null }>(
        "select customer_user_id from public.payment_submissions where id = $1",
        [subC.submission_id],
      );
      assert.equal(storedC.rows[0]?.customer_user_id, USER_C);

      const customerSubs = await asUser(db, USER_C, (tx) =>
        tx.query<{ id: string }>("select id from public.payment_submissions"),
      );
      assert.deepEqual(
        customerSubs.rows.map((row) => row.id),
        [subC.submission_id],
      );
      const customerOtherSub = await asUser(db, USER_C, (tx) =>
        tx.query("select id from public.payment_submissions where id = $1", [subA.submission_id]),
      );
      assert.equal(customerOtherSub.rows.length, 0);

      // A non-merchant customer cannot read requests, transactions or audit data.
      for (const table of ["payment_requests", "transactions", "audit_events"] as const) {
        const res = await asUser(db, USER_C, (tx) => tx.query(`select id from public.${table}`));
        assert.equal(res.rows.length, 0, `customer should not read ${table} directly`);
      }
    });
  });

  it("public lookup returns only minimal payment instructions", async () => {
    await withDatabase(async (db) => {
      await seedProfile(db, USER_A, "Alice");
      const merchantA = await seedMerchant(db, USER_A, "Alice Shop");
      const request = await createPaymentRequest(db, USER_A, merchantA, {
        description: "Campus lunch",
        amountMinor: 12500,
      });

      type PublicLookupRow = {
        public_code: string;
        description: string;
        amount_minor: number;
        currency: string;
        status: string;
        expires_at: Date | string | null;
        merchant_display_name: string;
      };

      const lookup = await asAnon(db, (tx) =>
        tx.query<PublicLookupRow>("select * from public.get_public_payment_request($1)", [
          request.public_code,
        ]),
      );
      assert.equal(lookup.rows.length, 1);
      const info = lookup.rows[0];
      assert.ok(info);
      assert.deepEqual(Object.keys(info).sort(), [
        "amount_minor",
        "currency",
        "description",
        "expires_at",
        "merchant_display_name",
        "public_code",
        "status",
      ]);
      assert.equal(info.public_code, request.public_code);
      assert.equal(info.description, "Campus lunch");
      assert.equal(Number(info.amount_minor), 12500);
      assert.equal(info.currency, "ETB");
      assert.equal(info.status, "created");
      assert.equal(info.expires_at, null);
      assert.equal(info.merchant_display_name, "Alice Shop");

      const missing = await asAnon(db, (tx) =>
        tx.query("select * from public.get_public_payment_request($1)", ["does-not-exist"]),
      );
      assert.equal(missing.rows.length, 0);
      const blank = await asAnon(db, (tx) =>
        tx.query("select * from public.get_public_payment_request($1)", ["   "]),
      );
      assert.equal(blank.rows.length, 0);

      const expired = await createPaymentRequest(db, USER_A, merchantA, {
        expiresAt: "2000-01-01T00:00:00Z",
      });
      const expiredLookup = await asAnon(db, (tx) =>
        tx.query<{ status: string }>("select * from public.get_public_payment_request($1)", [
          expired.public_code,
        ]),
      );
      assert.equal(expiredLookup.rows[0]?.status, "expired");

      // After a submission exists, the public lookup still exposes none of the
      // submission or evidence data.
      const submitted = await submitAs(db, null, {
        publicCode: request.public_code,
        provider: "telebirr",
        reference: "LOOKUP-001",
        amountMinor: 12500,
        evidence: `requests/${request.public_code}/77777777-7777-4777-8777-777777777777.png`,
      });
      const lookupAfter = await asAnon(db, (tx) =>
        tx.query<PublicLookupRow>("select * from public.get_public_payment_request($1)", [
          request.public_code,
        ]),
      );
      assert.equal(lookupAfter.rows.length, 1);
      const infoAfter = lookupAfter.rows[0];
      assert.ok(infoAfter);
      assert.deepEqual(Object.keys(infoAfter).sort(), Object.keys(info).sort());
      assert.equal(infoAfter.status, "pending_review");
      const serialized = JSON.stringify(infoAfter);
      assert.ok(!serialized.includes("evidence"));
      assert.ok(!serialized.includes("receipt.png"));
      assert.ok(!serialized.includes(submitted.submission_id));
      assert.ok(!serialized.includes(USER_A));
    });
  });

  it("submission workflow forces pending_review, normalizes references, and audits atomically", async () => {
    await withDatabase(async (db) => {
      await seedProfile(db, USER_A, "Alice");
      const merchantA = await seedMerchant(db, USER_A, "Alice Shop");
      const request = await createPaymentRequest(db, USER_A, merchantA, {
        description: "Campus lunch",
        amountMinor: 12500,
      });

      const submitted = await submitAs(db, null, {
        publicCode: request.public_code,
        provider: "  TeleBirr  ",
        reference: "  TXN-ABC-001 ",
        amountMinor: 12500,
        currency: "ETB",
        evidence: `requests/${request.public_code}/77777777-7777-4777-8777-777777777777.png`,
      });
      assert.equal(submitted.status, "pending_review");
      assert.equal(submitted.message, "Submission received and awaiting review.");
      assert.match(submitted.submission_id, /^[0-9a-f-]{36}$/i);

      const stored = await db.query<{
        status: string;
        provider_name: string;
        transaction_reference: string;
        evidence_object_path: string | null;
        submitted_amount_minor: number;
        currency: string;
        customer_user_id: string | null;
        review_reason: string | null;
        reviewed_at: Date | null;
        request_status: string;
      }>(
        `select s.status, s.provider_name, s.transaction_reference, s.evidence_object_path,
                s.submitted_amount_minor, s.currency, s.customer_user_id, s.review_reason,
                s.reviewed_at, pr.status as request_status
         from public.payment_submissions s
         join public.payment_requests pr on pr.id = s.payment_request_id
         where s.id = $1`,
        [submitted.submission_id],
      );
      const subRow = stored.rows[0];
      assert.ok(subRow);
      assert.equal(subRow.status, "pending_review");
      assert.equal(subRow.provider_name, "telebirr");
      assert.equal(subRow.transaction_reference, "txn-abc-001");
      assert.equal(
        subRow.evidence_object_path,
        `requests/${request.public_code}/77777777-7777-4777-8777-777777777777.png`,
      );
      assert.equal(Number(subRow.submitted_amount_minor), 12500);
      assert.equal(subRow.currency, "ETB");
      assert.equal(subRow.customer_user_id, null);
      assert.equal(subRow.review_reason, null);
      assert.equal(subRow.reviewed_at, null);
      assert.equal(subRow.request_status, "pending_review");

      const audits = await db.query<{
        actor_user_id: string | null;
        merchant_id: string | null;
        entity_type: string;
        entity_id: string;
        action: string;
        prev_request_status: string;
        new_request_status: string;
        new_submission_status: string;
        new_reference: string;
        reason: string | null;
      }>(
        `select actor_user_id, merchant_id, entity_type, entity_id, action,
                previous_state->>'request_status' as prev_request_status,
                new_state->>'request_status' as new_request_status,
                new_state->>'submission_status' as new_submission_status,
                new_state->>'transaction_reference' as new_reference,
                reason
         from public.audit_events
         where entity_id = $1`,
        [submitted.submission_id],
      );
      assert.equal(audits.rows.length, 1);
      const audit = audits.rows[0];
      assert.ok(audit);
      assert.equal(audit.actor_user_id, null);
      assert.equal(audit.merchant_id, merchantA);
      assert.equal(audit.entity_type, "payment_submission");
      assert.equal(audit.entity_id, submitted.submission_id);
      assert.equal(audit.action, "payment_submission.submitted");
      assert.equal(audit.prev_request_status, "created");
      assert.equal(audit.new_request_status, "pending_review");
      assert.equal(audit.new_submission_status, "pending_review");
      assert.equal(audit.new_reference, "txn-abc-001");
      assert.equal(audit.reason, null);
    });
  });

  it("submission workflow rejects duplicate normalized references and invalid/closed requests", async () => {
    await withDatabase(async (db) => {
      await seedProfile(db, USER_A, "Alice");
      await seedProfile(db, USER_B, "Bob");
      const merchantA = await seedMerchant(db, USER_A, "Alice Shop");
      const merchantB = await seedMerchant(db, USER_B, "Bob Shop");

      const request1 = await createPaymentRequest(db, USER_A, merchantA);
      await submitAs(db, null, {
        publicCode: request1.public_code,
        provider: "TeleBirr",
        reference: "DUP-001",
        amountMinor: 12500,
      });

      // Same normalized (provider_name, transaction_reference) is rejected
      // globally, even against another merchant's request.
      const requestB = await createPaymentRequest(db, USER_B, merchantB, { amountMinor: 9900 });
      await expectReject(
        submitAs(db, null, {
          publicCode: requestB.public_code,
          provider: "  telebirr ",
          reference: " dup-001 ",
          amountMinor: 9900,
        }),
        /already been submitted/i,
      );
      const requestBState = await db.query<{ status: string }>(
        "select status from public.payment_requests where id = $1",
        [requestB.id],
      );
      assert.equal(requestBState.rows[0]?.status, "created");
      const requestBSubs = await db.query(
        "select id from public.payment_submissions where payment_request_id = $1",
        [requestB.id],
      );
      assert.equal(requestBSubs.rows.length, 0);

      // A request already pending review rejects another submission.
      const request2 = await createPaymentRequest(db, USER_A, merchantA);
      await submitAs(db, null, {
        publicCode: request2.public_code,
        provider: "telebirr",
        reference: "PEND-001",
        amountMinor: 12500,
      });
      await expectReject(
        submitAs(db, null, {
          publicCode: request2.public_code,
          provider: "telebirr",
          reference: "PEND-002",
          amountMinor: 12500,
        }),
        /awaiting review/i,
      );

      await expectReject(
        submitAs(db, null, {
          publicCode: "missing-code",
          provider: "telebirr",
          reference: "NO-001",
          amountMinor: 12500,
        }),
        /not found/i,
      );

      const expired = await createPaymentRequest(db, USER_A, merchantA, {
        expiresAt: "2000-01-01T00:00:00Z",
      });
      await expectReject(
        submitAs(db, null, {
          publicCode: expired.public_code,
          provider: "telebirr",
          reference: "EXP-001",
          amountMinor: 12500,
        }),
        /expired/i,
      );

      // Input validation at the function boundary.
      const fresh = await createPaymentRequest(db, USER_A, merchantA);
      await expectReject(
        submitAs(db, null, {
          publicCode: fresh.public_code,
          provider: "   ",
          reference: "BAD-1",
          amountMinor: 12500,
        }),
        /provider name is required/i,
      );
      await expectReject(
        submitAs(db, null, {
          publicCode: fresh.public_code,
          provider: "telebirr",
          reference: "   ",
          amountMinor: 12500,
        }),
        /transaction reference is required/i,
      );
      await expectReject(
        submitAs(db, null, {
          publicCode: fresh.public_code,
          provider: "telebirr",
          reference: "BAD-2",
          amountMinor: 0,
        }),
        /greater than zero/i,
      );
      await expectReject(
        submitAs(db, null, {
          publicCode: fresh.public_code,
          provider: "telebirr",
          reference: "BAD-3",
          amountMinor: 12500,
          currency: "USD",
        }),
        /currency does not match/i,
      );
      await expectReject(
        submitAs(db, null, {
          publicCode: fresh.public_code,
          provider: "telebirr",
          reference: "BAD-4",
          amountMinor: 12500,
          evidence: "../secret",
        }),
        /evidence object path/i,
      );

      // A rejected/closed request rejects new submissions.
      const request3 = await createPaymentRequest(db, USER_A, merchantA);
      const sub3 = await submitAs(db, null, {
        publicCode: request3.public_code,
        provider: "telebirr",
        reference: "CLOSE-001",
        amountMinor: 12500,
      });
      await reviewAs(db, USER_A, sub3.submission_id, "rejected", "Not received");
      await expectReject(
        submitAs(db, null, {
          publicCode: request3.public_code,
          provider: "telebirr",
          reference: "CLOSE-002",
          amountMinor: 12500,
        }),
        /closed/i,
      );

      // Only the three valid submissions and their four audit events persist.
      const counts = await db.query<{ submissions: string; audits: string }>(
        `select
           (select count(*) from public.payment_submissions)::text as submissions,
           (select count(*) from public.audit_events)::text as audits`,
      );
      assert.deepEqual(counts.rows[0], { submissions: "3", audits: "4" });
    });
  });

  it("merchant review enforces ownership, transitions, verified ban, and atomic transaction + audit", async () => {
    await withDatabase(async (db) => {
      await seedProfile(db, USER_A, "Alice");
      await seedProfile(db, USER_B, "Bob");
      const merchantA = await seedMerchant(db, USER_A, "Alice Shop");
      await seedMerchant(db, USER_B, "Bob Shop");

      const request1 = await createPaymentRequest(db, USER_A, merchantA, {
        description: "Order one",
        amountMinor: 12500,
      });
      const sub1 = await submitAs(db, null, {
        publicCode: request1.public_code,
        provider: "telebirr",
        reference: "REV-001",
        amountMinor: 12500,
      });

      // Another merchant cannot review A's submission.
      await expectReject(
        reviewAs(db, USER_B, sub1.submission_id, "manually_confirmed"),
        /not authorized/i,
      );

      // 'verified' is never accepted, even from the owning merchant.
      await expectReject(
        reviewAs(db, USER_A, sub1.submission_id, "verified", "provider says so"),
        /invalid review decision|verified/i,
      );

      // Rejection requires a non-empty reason.
      await expectReject(
        reviewAs(db, USER_A, sub1.submission_id, "rejected", null),
        /rejection reason is required/i,
      );
      await expectReject(
        reviewAs(db, USER_A, sub1.submission_id, "rejected", "   "),
        /rejection reason is required/i,
      );

      // No state, transaction or audit change survives the failed attempts.
      const afterFailures = await db.query<{
        sub_status: string;
        req_status: string;
        transactions: string;
        audits: string;
      }>(
        `select
           (select status from public.payment_submissions where id = $1) as sub_status,
           (select status from public.payment_requests where id = $2) as req_status,
           (select count(*) from public.transactions)::text as transactions,
           (select count(*) from public.audit_events)::text as audits`,
        [sub1.submission_id, request1.id],
      );
      assert.deepEqual(afterFailures.rows[0], {
        sub_status: "pending_review",
        req_status: "pending_review",
        transactions: "0",
        audits: "1",
      });

      // Reject with a reason: no income transaction is created.
      const rejected = await reviewAs(
        db,
        USER_A,
        sub1.submission_id,
        "rejected",
        "  Payment not received  ",
      );
      assert.equal(rejected.submission_id, sub1.submission_id);
      assert.equal(rejected.status, "rejected");
      assert.equal(rejected.request_status, "rejected");
      assert.equal(rejected.transaction_id, null);

      const rejectedRow = await db.query<{
        status: string;
        review_reason: string | null;
        reviewed_by: string | null;
        reviewed_at: Date | null;
      }>(
        "select status, review_reason, reviewed_by, reviewed_at from public.payment_submissions where id = $1",
        [sub1.submission_id],
      );
      assert.equal(rejectedRow.rows[0]?.status, "rejected");
      assert.equal(rejectedRow.rows[0]?.review_reason, "Payment not received");
      assert.equal(rejectedRow.rows[0]?.reviewed_by, USER_A);
      assert.ok(rejectedRow.rows[0]?.reviewed_at);

      const request1Row = await db.query<{ status: string }>(
        "select status from public.payment_requests where id = $1",
        [request1.id],
      );
      assert.equal(request1Row.rows[0]?.status, "rejected");
      const transactionsAfterReject = await db.query("select id from public.transactions");
      assert.equal(transactionsAfterReject.rows.length, 0);

      const rejectAudit = await db.query<{
        actor_user_id: string | null;
        merchant_id: string | null;
        action: string;
        prev_submission_status: string;
        new_request_status: string;
        reason: string | null;
      }>(
        `select actor_user_id, merchant_id, action,
                previous_state->>'submission_status' as prev_submission_status,
                new_state->>'request_status' as new_request_status,
                reason
         from public.audit_events
         where entity_id = $1 and action = 'payment_submission.rejected'`,
        [sub1.submission_id],
      );
      assert.equal(rejectAudit.rows.length, 1);
      assert.equal(rejectAudit.rows[0]?.actor_user_id, USER_A);
      assert.equal(rejectAudit.rows[0]?.merchant_id, merchantA);
      assert.equal(rejectAudit.rows[0]?.prev_submission_status, "pending_review");
      assert.equal(rejectAudit.rows[0]?.new_request_status, "rejected");
      assert.equal(rejectAudit.rows[0]?.reason, "Payment not received");

      // Re-reviewing a decided submission is an invalid state transition and
      // adds no transaction or audit event.
      await expectReject(
        reviewAs(db, USER_A, sub1.submission_id, "manually_confirmed"),
        /invalid state transition|already been reviewed/i,
      );
      const auditsAfterRetry = await db.query<{ count: string }>(
        "select count(*)::text as count from public.audit_events where entity_id = $1",
        [sub1.submission_id],
      );
      assert.equal(auditsAfterRetry.rows[0]?.count, "2");

      // Manual confirmation: creates one income transaction (source = manual)
      // and a matching audit event.
      const request2 = await createPaymentRequest(db, USER_A, merchantA, {
        description: "Order two",
        amountMinor: 25000,
      });
      const sub2 = await submitAs(db, null, {
        publicCode: request2.public_code,
        provider: "telebirr",
        reference: "REV-002",
        amountMinor: 25000,
      });
      const confirmed = await reviewAs(db, USER_A, sub2.submission_id, "manually_confirmed", null);
      assert.equal(confirmed.submission_id, sub2.submission_id);
      assert.equal(confirmed.status, "manually_confirmed");
      assert.equal(confirmed.request_status, "manually_confirmed");
      assert.ok(confirmed.transaction_id);
      assert.equal(confirmed.message, "Submission manually confirmed.");

      const confirmedSub = await db.query<{
        status: string;
        review_reason: string | null;
        reviewed_by: string | null;
        reviewed_at: Date | null;
      }>(
        "select status, review_reason, reviewed_by, reviewed_at from public.payment_submissions where id = $1",
        [sub2.submission_id],
      );
      assert.equal(confirmedSub.rows[0]?.status, "manually_confirmed");
      assert.equal(confirmedSub.rows[0]?.review_reason, "Manually confirmed by merchant.");
      assert.equal(confirmedSub.rows[0]?.reviewed_by, USER_A);
      assert.ok(confirmedSub.rows[0]?.reviewed_at);

      const request2Row = await db.query<{ status: string }>(
        "select status from public.payment_requests where id = $1",
        [request2.id],
      );
      assert.equal(request2Row.rows[0]?.status, "manually_confirmed");

      const tx = await db.query<{
        merchant_id: string | null;
        owner_user_id: string;
        payment_submission_id: string | null;
        transaction_type: string;
        description: string;
        amount_minor: number;
        currency: string;
        source: string;
        receipt_id: string | null;
      }>(
        `select merchant_id, owner_user_id, payment_submission_id, transaction_type,
                description, amount_minor, currency, source, receipt_id
         from public.transactions
         where id = $1`,
        [confirmed.transaction_id],
      );
      assert.equal(tx.rows.length, 1);
      const txRow = tx.rows[0];
      assert.ok(txRow);
      assert.equal(txRow.merchant_id, merchantA);
      assert.equal(txRow.owner_user_id, USER_A);
      assert.equal(txRow.payment_submission_id, sub2.submission_id);
      assert.equal(txRow.transaction_type, "income");
      assert.equal(txRow.description, "Order two");
      assert.equal(Number(txRow.amount_minor), 25000);
      assert.equal(txRow.currency, "ETB");
      assert.equal(txRow.source, "manual");
      assert.equal(txRow.receipt_id, null);

      const confirmAudit = await db.query<{
        actor_user_id: string | null;
        merchant_id: string | null;
        action: string;
        prev_submission_status: string;
        new_submission_status: string;
        new_request_status: string;
        new_transaction_id: string | null;
        reason: string | null;
      }>(
        `select actor_user_id, merchant_id, action,
                previous_state->>'submission_status' as prev_submission_status,
                new_state->>'submission_status' as new_submission_status,
                new_state->>'request_status' as new_request_status,
                new_state->>'transaction_id' as new_transaction_id,
                reason
         from public.audit_events
         where entity_id = $1 and action = 'payment_submission.manually_confirmed'`,
        [sub2.submission_id],
      );
      assert.equal(confirmAudit.rows.length, 1);
      assert.equal(confirmAudit.rows[0]?.actor_user_id, USER_A);
      assert.equal(confirmAudit.rows[0]?.merchant_id, merchantA);
      assert.equal(confirmAudit.rows[0]?.prev_submission_status, "pending_review");
      assert.equal(confirmAudit.rows[0]?.new_submission_status, "manually_confirmed");
      assert.equal(confirmAudit.rows[0]?.new_request_status, "manually_confirmed");
      assert.equal(confirmAudit.rows[0]?.new_transaction_id, confirmed.transaction_id);
      assert.equal(confirmAudit.rows[0]?.reason, "Manually confirmed by merchant.");

      // Retrying confirmation cannot create a second transaction or audit row.
      await expectReject(
        reviewAs(db, USER_A, sub2.submission_id, "manually_confirmed"),
        /invalid state transition/i,
      );
      const txCount = await db.query<{ count: string }>(
        "select count(*)::text as count from public.transactions",
      );
      assert.equal(txCount.rows[0]?.count, "1");
      const confirmAuditCount = await db.query<{ count: string }>(
        "select count(*)::text as count from public.audit_events where entity_id = $1",
        [sub2.submission_id],
      );
      assert.equal(confirmAuditCount.rows[0]?.count, "2");

      // A mismatched submitted amount cannot be manually confirmed.
      const request3 = await createPaymentRequest(db, USER_A, merchantA, { amountMinor: 12500 });
      const sub3 = await submitAs(db, null, {
        publicCode: request3.public_code,
        provider: "telebirr",
        reference: "REV-003",
        amountMinor: 10000,
      });
      await expectReject(
        reviewAs(db, USER_A, sub3.submission_id, "manually_confirmed"),
        /does not match/i,
      );

      // Atomicity: force the audit insert to fail after the transaction insert
      // and verify the entire review rolls back.
      const request4 = await createPaymentRequest(db, USER_A, merchantA, { amountMinor: 12500 });
      const sub4 = await submitAs(db, null, {
        publicCode: request4.public_code,
        provider: "telebirr",
        reference: "REV-004",
        amountMinor: 12500,
      });
      await db.exec(`
        create or replace function public.test_fail_audit_insert()
        returns trigger
        language plpgsql
        as $$
        begin
          raise exception 'simulated audit failure' using errcode = 'P0001';
        end;
        $$;
        create trigger test_fail_audit_insert
        before insert on public.audit_events
        for each row execute function public.test_fail_audit_insert();
      `);
      try {
        await expectReject(
          reviewAs(db, USER_A, sub4.submission_id, "manually_confirmed"),
          /simulated audit failure/i,
        );
      } finally {
        await db.exec(
          "drop trigger if exists test_fail_audit_insert on public.audit_events; drop function if exists public.test_fail_audit_insert();",
        );
      }

      const afterRollback = await db.query<{
        sub_status: string;
        reviewed_by: string | null;
        req_status: string;
        transactions: string;
        audits: string;
      }>(
        `select
           (select status from public.payment_submissions where id = $1) as sub_status,
           (select reviewed_by from public.payment_submissions where id = $1) as reviewed_by,
           (select status from public.payment_requests where id = $2) as req_status,
           (select count(*) from public.transactions)::text as transactions,
           (select count(*) from public.audit_events where entity_id = $1)::text as audits`,
        [sub4.submission_id, request4.id],
      );
      assert.deepEqual(afterRollback.rows[0], {
        sub_status: "pending_review",
        reviewed_by: null,
        req_status: "pending_review",
        transactions: "1",
        audits: "1",
      });

      // Once the simulated failure is removed, the same review succeeds.
      const retry = await reviewAs(db, USER_A, sub4.submission_id, "manually_confirmed");
      assert.equal(retry.status, "manually_confirmed");
      assert.ok(retry.transaction_id);
    });
  });

  it("0011 preserves existing records and RPC privileges when replacing the evidence workflow", async () => {
    const snapshot = async (db: PGlite) => {
      const state = await preservedPrivilegeState(db);
      const metadata = await db.query<{ oid: number }>(
        `select oid, proowner, proacl, prosecdef, provolatile, proconfig, pronargdefaults
         from pg_proc where oid = 'public.submit_payment_reference(text,text,text,bigint,text,text,text)'::regprocedure`,
      );
      // Only this function's implementation is intentionally replaced by 0011.
      assert.ok(state.functions);
      state.functions = state.functions.map((row) => {
        const fn = row as Record<string, unknown>;
        return fn.oid === metadata.rows[0]?.oid ? { ...fn, definition: "replaced by 0011" } : fn;
      });
      const records: unknown[] = [];
      for (const table of FINANCIAL_TABLES) {
        records.push((await db.query(`select * from public.${table} order by id`)).rows);
      }
      return { state, metadata: metadata.rows, records };
    };
    let before: Awaited<ReturnType<typeof snapshot>> | undefined;
    const db = await createTestDatabase(undefined, undefined, undefined, async (legacy) => {
      const owner = "99999999-9999-4999-8999-999999999999";
      await legacy.query("insert into auth.users (id, email) values ($1, $2)", [
        owner,
        "upgrade@example.test",
      ]);
      await seedProfile(legacy, owner, "Fictional legacy owner");
      const merchant = await seedMerchant(legacy, owner, "Fictional legacy shop");
      const request = await createPaymentRequest(legacy, owner, merchant);
      const other = await createPaymentRequest(legacy, owner, merchant);
      // Historical versions allowed this foreign path. The upgrade must not rewrite history.
      await submitAs(legacy, null, {
        publicCode: request.public_code,
        provider: "Fictional provider",
        reference: "TEST-LEGACY",
        amountMinor: 12500,
        evidence: `requests/${other.public_code}/77777777-7777-4777-8777-777777777777.png`,
      });
      before = await snapshot(legacy);
    });
    try {
      assert.ok(before, "0011 must run after the service-role lockdown");
      assert.deepEqual(await snapshot(db), before);
    } finally {
      await db.close();
    }
  });

  it("direct submission RPC rejects foreign evidence before writes or idempotent returns", async () => {
    await withDatabase(async (db) => {
      await seedProfile(db, USER_A, "Fictional owner A");
      await seedProfile(db, USER_B, "Fictional owner B");
      await seedProfile(db, USER_C, "Fictional customer");
      const merchantA = await seedMerchant(db, USER_A, "Fictional shop A");
      const merchantB = await seedMerchant(db, USER_B, "Fictional shop B");
      const request = await createPaymentRequest(db, USER_A, merchantA);
      const sameMerchantRequest = await createPaymentRequest(db, USER_A, merchantA);
      const otherMerchantRequest = await createPaymentRequest(db, USER_B, merchantB);
      const file = "77777777-7777-4777-8777-777777777777.png";
      const snapshot = async () => {
        const records: unknown[] = [];
        for (const table of FINANCIAL_TABLES) {
          records.push((await db.query(`select * from public.${table} order by id`)).rows);
        }
        return records;
      };
      const invalidPaths = [
        `requests/${sameMerchantRequest.public_code}/${file}`,
        `requests/${otherMerchantRequest.public_code}/${file}`,
        `requests/${request.public_code}-extra/${file}`,
        `requests/${request.public_code}/nested/${file}`,
        `requests/${request.public_code}/%2e%2e/${file}`,
        `requests/${request.public_code}/${file}?download=1`,
        `requests/${request.public_code}/${file}.exe`,
        `requests/${request.public_code}/not-generated.png`,
        `receipts/${request.public_code}/${file}`,
      ];
      for (const userId of [null, USER_C]) {
        const before = await snapshot();
        for (const evidence of invalidPaths) {
          await assert.rejects(
            submitAs(db, userId, {
              publicCode: request.public_code,
              provider: "Fictional provider",
              reference: "TEST-OWNERSHIP",
              amountMinor: 12500,
              evidence,
            }),
            { code: "22023" },
            evidence,
          );
          assert.deepEqual(
            await snapshot(),
            before,
            "Rejected RPC must leave all financial and audit rows unchanged",
          );
        }
      }

      await submitAs(db, null, {
        publicCode: request.public_code,
        provider: "Fictional provider",
        reference: "TEST-VALID",
        amountMinor: 12500,
        evidence: `requests/${request.public_code}/${file}`,
        idempotencyKey: "ownership-retry",
      });
      const beforeRetry = await snapshot();
      for (const userId of [null, USER_C]) {
        await assert.rejects(
          submitAs(db, userId, {
            publicCode: request.public_code,
            provider: "Fictional provider",
            reference: "TEST-VALID",
            amountMinor: 12500,
            evidence: invalidPaths[0],
            idempotencyKey: "ownership-retry",
          }),
          { code: "22023" },
        );
        assert.deepEqual(await snapshot(), beforeRetry);
      }
    });
  });

  it("direct submission RPC accepts every generated extension and submissions without evidence", async () => {
    await withDatabase(async (db) => {
      await seedProfile(db, USER_A, "Fictional owner");
      await seedProfile(db, USER_C, "Fictional customer");
      const merchant = await seedMerchant(db, USER_A, "Fictional shop");
      for (const userId of [null, USER_C]) {
        for (const ext of ["jpg", "png", "webp", "pdf", null, "", "   "]) {
          const request = await createPaymentRequest(db, USER_A, merchant);
          const evidence = ext?.trim()
            ? `requests/${request.public_code}/77777777-7777-4777-8777-777777777777.${ext}`
            : ext;
          const result = await submitAs(db, userId, {
            publicCode: request.public_code,
            provider: "Fictional provider",
            reference: `TEST-${request.public_code}`,
            amountMinor: 12500,
            evidence,
          });
          assert.equal(result.status, "pending_review");
          const stored = await db.query<{ evidence_object_path: string | null }>(
            "select evidence_object_path from public.payment_submissions where id = $1",
            [result.submission_id],
          );
          assert.equal(stored.rows[0]?.evidence_object_path, evidence?.trim() || null);
        }
      }
      assert.equal((await db.query("select * from public.transactions")).rows.length, 0);
    });
  });

  it("submission idempotency returns existing submission on retry and isolates across requests", async () => {
    await withDatabase(async (db) => {
      await seedProfile(db, USER_A, "Alice");
      await seedProfile(db, USER_B, "Bob");
      const merchantA = await seedMerchant(db, USER_A, "Alice Shop");
      const merchantB = await seedMerchant(db, USER_B, "Bob Shop");

      const requestA = await createPaymentRequest(db, USER_A, merchantA, {
        description: "Order A",
        amountMinor: 12500,
      });
      const requestB = await createPaymentRequest(db, USER_B, merchantB, {
        description: "Order B",
        amountMinor: 9900,
      });

      // First submission with an idempotency key creates a pending_review row.
      const first = await submitAs(db, null, {
        publicCode: requestA.public_code,
        provider: "telebirr",
        reference: "IDEMP-001",
        amountMinor: 12500,
        currency: "ETB",
        evidence: `requests/${requestA.public_code}/11111111-1111-4111-8111-111111111111.png`,
        idempotencyKey: "  retry-key-001  ",
      });
      assert.equal(first.status, "pending_review");

      const stored = await db.query<{ idempotency_key: string | null }>(
        "select idempotency_key from public.payment_submissions where id = $1",
        [first.submission_id],
      );
      assert.equal(stored.rows[0]?.idempotency_key, "retry-key-001");

      // Idempotent retry on the same request returns the exact same submission
      // without creating duplicate submissions or duplicate audit events.
      const retry = await submitAs(db, null, {
        publicCode: requestA.public_code,
        provider: "telebirr",
        reference: "IDEMP-001",
        amountMinor: 12500,
        currency: "ETB",
        idempotencyKey: "retry-key-001",
      });
      assert.equal(retry.submission_id, first.submission_id);
      assert.equal(retry.status, "pending_review");

      const countsAfterRetry = await db.query<{ submissions: string; audits: string }>(
        `select
           (select count(*) from public.payment_submissions where payment_request_id = $1)::text as submissions,
           (select count(*) from public.audit_events where entity_id = $2)::text as audits`,
        [requestA.id, first.submission_id],
      );
      assert.deepEqual(countsAfterRetry.rows[0], { submissions: "1", audits: "1" });

      // Cross-request isolation: reusing the exact same idempotency key on a
      // different payment request creates a distinct submission for Request B
      // and never returns Request A's submission.
      const second = await submitAs(db, null, {
        publicCode: requestB.public_code,
        provider: "telebirr",
        reference: "IDEMP-002",
        amountMinor: 9900,
        currency: "ETB",
        idempotencyKey: "retry-key-001",
      });
      assert.notEqual(second.submission_id, first.submission_id);
      assert.equal(second.status, "pending_review");

      const secondStored = await db.query<{
        payment_request_id: string;
        idempotency_key: string | null;
      }>(
        "select payment_request_id, idempotency_key from public.payment_submissions where id = $1",
        [second.submission_id],
      );
      assert.equal(secondStored.rows[0]?.payment_request_id, requestB.id);
      assert.equal(secondStored.rows[0]?.idempotency_key, "retry-key-001");

      // After Request A is manually confirmed, retrying with the same
      // idempotency key still returns the existing submission with its real status.
      await reviewAs(db, USER_A, first.submission_id, "manually_confirmed");
      const retryAfterReview = await submitAs(db, null, {
        publicCode: requestA.public_code,
        provider: "telebirr",
        reference: "IDEMP-001",
        amountMinor: 12500,
        idempotencyKey: "retry-key-001",
      });
      assert.equal(retryAfterReview.submission_id, first.submission_id);
      assert.equal(retryAfterReview.status, "manually_confirmed");

      // Direct duplicate insert of (payment_request_id, idempotency_key) is
      // rejected by the partial unique index.
      await expectReject(
        db.query(
          `insert into public.payment_submissions
             (payment_request_id, provider_name, transaction_reference, submitted_amount_minor, currency, status, idempotency_key)
           values ($1, 'telebirr', 'IDEMP-DB-DUP', 12500, 'ETB', 'pending_review', 'retry-key-001')`,
          [requestA.id],
        ),
        /duplicate key|unique constraint/i,
      );

      // Invalid idempotency keys are rejected at the function boundary.
      const requestC = await createPaymentRequest(db, USER_A, merchantA, { amountMinor: 5000 });
      await expectReject(
        submitAs(db, null, {
          publicCode: requestC.public_code,
          provider: "telebirr",
          reference: "IDEMP-BAD-1",
          amountMinor: 5000,
          idempotencyKey: "bad key with spaces",
        }),
        /invalid idempotency key/i,
      );
      await expectReject(
        submitAs(db, null, {
          publicCode: requestC.public_code,
          provider: "telebirr",
          reference: "IDEMP-BAD-2",
          amountMinor: 5000,
          idempotencyKey: "a".repeat(129),
        }),
        /idempotency key is too long/i,
      );
    });
  });

  it("receipts: enforces cross-merchant isolation, column-level insert rules, and direct-write denial", async () => {
    await withDatabase(async (db) => {
      await seedProfile(db, USER_A, "Alice");
      await seedProfile(db, USER_B, "Bob");
      await seedProfile(db, USER_C, "Carol");
      const merchantA = await seedMerchant(db, USER_A, "Alice Shop");
      const merchantB = await seedMerchant(db, USER_B, "Bob Shop");

      const recA = await asUser(db, USER_A, (tx) =>
        tx.query<{ id: string; extraction_status: string }>(
          `insert into public.receipts (merchant_id, owner_user_id, storage_object_path, merchant_label)
           values ($1, $2, $3, $4)
           returning id, extraction_status`,
          [merchantA, USER_A, `receipts/${merchantA}/a1.png`, "Stationery Shop"],
        ),
      );
      assert.equal(recA.rows[0]?.extraction_status, "not_started");
      const receiptAId = recA.rows[0]?.id;
      assert.ok(receiptAId);

      const recB = await asUser(db, USER_B, (tx) =>
        tx.query<{ id: string }>(
          `insert into public.receipts (merchant_id, owner_user_id, storage_object_path)
           values ($1, $2, $3)
           returning id`,
          [merchantB, USER_B, `receipts/${merchantB}/b1.pdf`],
        ),
      );
      const receiptBId = recB.rows[0]?.id;
      assert.ok(receiptBId);

      // Cannot spoof another merchant or owner_user_id.
      await expectReject(
        asUser(db, USER_A, (tx) =>
          tx.query(
            `insert into public.receipts (merchant_id, owner_user_id, storage_object_path)
             values ($1, $2, 'receipts/spoof.png')`,
            [merchantB, USER_A],
          ),
        ),
        /row-level security/i,
      );
      await expectReject(
        asUser(db, USER_A, (tx) =>
          tx.query(
            `insert into public.receipts (merchant_id, owner_user_id, storage_object_path)
             values ($1, $2, 'receipts/spoof.png')`,
            [merchantA, USER_B],
          ),
        ),
        /row-level security/i,
      );

      // Cannot set extraction_status directly.
      await expectReject(
        asUser(db, USER_A, (tx) =>
          tx.query(
            `insert into public.receipts (merchant_id, owner_user_id, storage_object_path, extraction_status)
             values ($1, $2, 'receipts/bad.png', 'confirmed')`,
            [merchantA, USER_A],
          ),
        ),
        /permission denied/i,
      );

      // Rejects traversal paths and non-positive totals.
      await expectReject(
        asUser(db, USER_A, (tx) =>
          tx.query(
            `insert into public.receipts (merchant_id, owner_user_id, storage_object_path)
             values ($1, $2, '../escape.png')`,
            [merchantA, USER_A],
          ),
        ),
        /check constraint|storage_object_path/i,
      );
      await expectReject(
        asUser(db, USER_A, (tx) =>
          tx.query(
            `insert into public.receipts (merchant_id, owner_user_id, storage_object_path, total_minor, currency)
             values ($1, $2, $3, 0, 'ETB')`,
            [merchantA, USER_A, `receipts/${merchantA}/zero.png`],
          ),
        ),
        /check constraint|total_minor/i,
      );

      // Cross-merchant SELECT isolation.
      const listA = await asUser(db, USER_A, (tx) =>
        tx.query<{ id: string }>("select id from public.receipts"),
      );
      assert.deepEqual(
        listA.rows.map((r) => r.id),
        [receiptAId],
      );

      const crossRead = await asUser(db, USER_A, (tx) =>
        tx.query("select id from public.receipts where id = $1", [receiptBId]),
      );
      assert.equal(crossRead.rows.length, 0);

      const customerList = await asUser(db, USER_C, (tx) =>
        tx.query("select id from public.receipts"),
      );
      assert.equal(customerList.rows.length, 0);

      // Direct UPDATE/DELETE are denied.
      await expectReject(
        asUser(db, USER_A, (tx) =>
          tx.query("update public.receipts set merchant_label = 'X' where id = $1", [receiptAId]),
        ),
        /permission denied/i,
      );
      await expectReject(
        asUser(db, USER_A, (tx) =>
          tx.query("delete from public.receipts where id = $1", [receiptAId]),
        ),
        /permission denied/i,
      );
    });
  });

  it("create_manual_transaction: enforces ownership, validation, source=manual, and atomic audit", async () => {
    await withDatabase(async (db) => {
      await seedProfile(db, USER_A, "Alice");
      await seedProfile(db, USER_B, "Bob");
      await seedProfile(db, USER_C, "Carol");
      const merchantA = await seedMerchant(db, USER_A, "Alice Shop");
      await seedMerchant(db, USER_B, "Bob Shop");

      // User without a merchant workspace is rejected.
      await expectReject(
        asUser(db, USER_C, (tx) =>
          tx.query(
            "select * from public.create_manual_transaction('income', 'No shop', 1000, 'ETB', null, null)",
          ),
        ),
        /not authorized/i,
      );

      // Input validation.
      await expectReject(
        asUser(db, USER_A, (tx) =>
          tx.query(
            "select * from public.create_manual_transaction('transfer', 'Bad', 1000, 'ETB', null, null)",
          ),
        ),
        /transaction type must be income or expense/i,
      );
      await expectReject(
        asUser(db, USER_A, (tx) =>
          tx.query(
            "select * from public.create_manual_transaction('income', '   ', 1000, 'ETB', null, null)",
          ),
        ),
        /description is required/i,
      );
      await expectReject(
        asUser(db, USER_A, (tx) =>
          tx.query(
            "select * from public.create_manual_transaction('expense', 'Zero', 0, 'ETB', null, null)",
          ),
        ),
        /greater than zero/i,
      );
      await expectReject(
        asUser(db, USER_A, (tx) =>
          tx.query(
            "select * from public.create_manual_transaction('expense', 'Bad curr', 500, 'ET', null, null)",
          ),
        ),
        /3-letter uppercase/i,
      );

      // Valid manual expense creation.
      const created = await asUser(db, USER_A, (tx) =>
        tx.query<{
          id: string;
          merchant_id: string;
          owner_user_id: string;
          transaction_type: string;
          description: string;
          category: string | null;
          amount_minor: string | number;
          currency: string;
          source: string;
        }>(
          "select * from public.create_manual_transaction('expense', '  Paper cups  ', 4500, 'etb', '  Supplies  ', '2026-05-01T10:00:00Z')",
        ),
      );
      const txRow = created.rows[0];
      assert.ok(txRow);
      assert.equal(txRow.merchant_id, merchantA);
      assert.equal(txRow.owner_user_id, USER_A);
      assert.equal(txRow.transaction_type, "expense");
      assert.equal(txRow.description, "Paper cups");
      assert.equal(txRow.category, "Supplies");
      assert.equal(Number(txRow.amount_minor), 4500);
      assert.equal(txRow.currency, "ETB");
      assert.equal(txRow.source, "manual");

      // Audit event created atomically.
      const audits = await db.query<{ action: string; entity_type: string; merchant_id: string }>(
        "select action, entity_type, merchant_id from public.audit_events where entity_id = $1",
        [txRow.id],
      );
      assert.equal(audits.rows.length, 1);
      assert.deepEqual(audits.rows[0], {
        action: "transaction.manual_created",
        entity_type: "transaction",
        merchant_id: merchantA,
      });

      // Merchant B cannot see Merchant A's transaction.
      const visibleToB = await asUser(db, USER_B, (tx) =>
        tx.query("select id from public.transactions where id = $1", [txRow.id]),
      );
      assert.equal(visibleToB.rows.length, 0);

      // Atomicity: audit failure rolls back transaction insert.
      await db.exec(`
        create or replace function public.test_fail_tx_audit()
        returns trigger language plpgsql as $$
        begin raise exception 'simulated audit failure' using errcode = 'P0001'; end;
        $$;
        create trigger test_fail_tx_audit
        before insert on public.audit_events
        for each row execute function public.test_fail_tx_audit();
      `);
      try {
        await expectReject(
          asUser(db, USER_A, (tx) =>
            tx.query(
              "select * from public.create_manual_transaction('income', 'Rollback me', 9000, 'ETB', null, null)",
            ),
          ),
          /simulated audit failure/i,
        );
      } finally {
        await db.exec(
          "drop trigger if exists test_fail_tx_audit on public.audit_events; drop function if exists public.test_fail_tx_audit();",
        );
      }
      const txCount = await db.query<{ count: string }>(
        "select count(*)::text as count from public.transactions",
      );
      assert.equal(txCount.rows[0]?.count, "1");
    });
  });

  it("confirm_receipt_fields: enforces ownership, status transitions, validation, and atomic audit", async () => {
    await withDatabase(async (db) => {
      await seedProfile(db, USER_A, "Alice");
      await seedProfile(db, USER_B, "Bob");
      const merchantA = await seedMerchant(db, USER_A, "Alice Shop");
      await seedMerchant(db, USER_B, "Bob Shop");

      const recRes = await asUser(db, USER_A, (tx) =>
        tx.query<{ id: string }>(
          `insert into public.receipts (merchant_id, owner_user_id, storage_object_path)
           values ($1, $2, $3) returning id`,
          [merchantA, USER_A, `receipts/${merchantA}/r1.jpg`],
        ),
      );
      const receiptId = recRes.rows[0]?.id;
      assert.ok(receiptId);

      // Merchant B cannot update Merchant A's receipt.
      await expectReject(
        asUser(db, USER_B, (tx) =>
          tx.query(
            "select * from public.confirm_receipt_fields($1, 'Hacked', '2026-05-01', 1000, 'ETB')",
            [receiptId],
          ),
        ),
        /not authorized/i,
      );

      // Missing receipt -> not found.
      await expectReject(
        asUser(db, USER_A, (tx) =>
          tx.query(
            "select * from public.confirm_receipt_fields($1, 'Shop', '2026-05-01', 1000, 'ETB')",
            ["00000000-0000-4000-8000-000000000000"],
          ),
        ),
        /receipt not found/i,
      );

      // Validation errors.
      await expectReject(
        asUser(db, USER_A, (tx) =>
          tx.query(
            "select * from public.confirm_receipt_fields($1, 'Shop', '2026-05-01', 0, 'ETB')",
            [receiptId],
          ),
        ),
        /greater than zero/i,
      );
      await expectReject(
        asUser(db, USER_A, (tx) =>
          tx.query(
            "select * from public.confirm_receipt_fields($1, 'Shop', '2026-05-01', 1500, null)",
            [receiptId],
          ),
        ),
        /currency is required/i,
      );

      // Incomplete fields -> needs_review.
      const partial = await asUser(db, USER_A, (tx) =>
        tx.query<{ extraction_status: string; merchant_label: string | null }>(
          "select * from public.confirm_receipt_fields($1, '  Corner Mart  ', null, null, null)",
          [receiptId],
        ),
      );
      assert.equal(partial.rows[0]?.extraction_status, "needs_review");
      assert.equal(partial.rows[0]?.merchant_label, "Corner Mart");

      // Complete fields -> confirmed.
      const confirmed = await asUser(db, USER_A, (tx) =>
        tx.query<{
          extraction_status: string;
          merchant_label: string | null;
          total_minor: string | number | null;
          currency: string | null;
        }>(
          "select * from public.confirm_receipt_fields($1, 'Corner Mart', '2026-05-12', 12345, 'etb')",
          [receiptId],
        ),
      );
      assert.equal(confirmed.rows[0]?.extraction_status, "confirmed");
      assert.equal(confirmed.rows[0]?.merchant_label, "Corner Mart");
      assert.equal(Number(confirmed.rows[0]?.total_minor), 12345);
      assert.equal(confirmed.rows[0]?.currency, "ETB");

      // Two audit events written (updated then confirmed).
      const audits = await db.query<{ action: string }>(
        "select action from public.audit_events where entity_id = $1 order by created_at",
        [receiptId],
      );
      assert.deepEqual(
        audits.rows.map((r) => r.action),
        ["receipt.fields_updated", "receipt.fields_confirmed"],
      );
    });
  });

  it("record_receipt_extraction_result: enforces ownership, bans confirmed, preserves fields on failed, and audits atomically", async () => {
    await withDatabase(async (db) => {
      await seedProfile(db, USER_A, "Alice");
      await seedProfile(db, USER_B, "Bob");
      const merchantA = await seedMerchant(db, USER_A, "Alice Shop");
      await seedMerchant(db, USER_B, "Bob Shop");

      const recRes = await asUser(db, USER_A, (tx) =>
        tx.query<{ id: string }>(
          `insert into public.receipts (merchant_id, owner_user_id, storage_object_path)
           values ($1, $2, $3) returning id`,
          [merchantA, USER_A, `receipts/${merchantA}/ext1.jpg`],
        ),
      );
      const receiptId = recRes.rows[0]?.id;
      assert.ok(receiptId);

      // anon cannot call the extraction RPC.
      await expectReject(
        asAnon(db, (tx) =>
          tx.query(
            "select * from public.record_receipt_extraction_result($1, 'needs_review', 'Shop', '2026-05-01', 1000, 'ETB')",
            [receiptId],
          ),
        ),
        /permission denied/i,
      );

      // Merchant B cannot record extraction on Merchant A's receipt.
      await expectReject(
        asUser(db, USER_B, (tx) =>
          tx.query(
            "select * from public.record_receipt_extraction_result($1, 'needs_review', 'Evil', '2026-05-01', 1000, 'ETB')",
            [receiptId],
          ),
        ),
        /not authorized/i,
      );

      // AI extraction can never set status to 'confirmed'.
      await expectReject(
        asUser(db, USER_A, (tx) =>
          tx.query(
            "select * from public.record_receipt_extraction_result($1, 'confirmed', 'Shop', '2026-05-01', 1000, 'ETB')",
            [receiptId],
          ),
        ),
        /needs_review or failed/i,
      );

      // Valid suggestion writes fields + needs_review + audit event.
      const suggested = await asUser(db, USER_A, (tx) =>
        tx.query<{
          extraction_status: string;
          merchant_label: string | null;
          total_minor: string | number | null;
          currency: string | null;
        }>(
          "select * from public.record_receipt_extraction_result($1, 'needs_review', '  Suggested Mart  ', '2026-05-14', 24500, 'etb')",
          [receiptId],
        ),
      );
      assert.equal(suggested.rows[0]?.extraction_status, "needs_review");
      assert.equal(suggested.rows[0]?.merchant_label, "Suggested Mart");
      assert.equal(Number(suggested.rows[0]?.total_minor), 24500);
      assert.equal(suggested.rows[0]?.currency, "ETB");

      // Failed attempt sets status='failed' while preserving existing fields.
      const failed = await asUser(db, USER_A, (tx) =>
        tx.query<{
          extraction_status: string;
          merchant_label: string | null;
          total_minor: string | number | null;
          currency: string | null;
        }>(
          "select * from public.record_receipt_extraction_result($1, 'failed', null, null, null, null)",
          [receiptId],
        ),
      );
      assert.equal(failed.rows[0]?.extraction_status, "failed");
      assert.equal(failed.rows[0]?.merchant_label, "Suggested Mart");
      assert.equal(Number(failed.rows[0]?.total_minor), 24500);
      assert.equal(failed.rows[0]?.currency, "ETB");

      // Audit events recorded atomically.
      const audits = await db.query<{ action: string }>(
        "select action from public.audit_events where entity_id = $1 order by created_at",
        [receiptId],
      );
      assert.deepEqual(
        audits.rows.map((r) => r.action),
        ["receipt.extraction_suggested", "receipt.extraction_failed"],
      );

      // Atomicity: audit failure rolls back extraction update.
      await db.exec(`
        create or replace function public.test_fail_extract_audit()
        returns trigger language plpgsql as $$
        begin raise exception 'simulated extraction audit failure' using errcode = 'P0001'; end;
        $$;
        create trigger test_fail_extract_audit
        before insert on public.audit_events
        for each row execute function public.test_fail_extract_audit();
      `);
      try {
        await expectReject(
          asUser(db, USER_A, (tx) =>
            tx.query(
              "select * from public.record_receipt_extraction_result($1, 'needs_review', 'Rollback Mart', '2026-05-15', 9900, 'ETB')",
              [receiptId],
            ),
          ),
          /simulated extraction audit failure/i,
        );
      } finally {
        await db.exec(
          "drop trigger if exists test_fail_extract_audit on public.audit_events; drop function if exists public.test_fail_extract_audit();",
        );
      }
      const afterRollback = await db.query<{ merchant_label: string; extraction_status: string }>(
        "select merchant_label, extraction_status from public.receipts where id = $1",
        [receiptId],
      );
      assert.deepEqual(afterRollback.rows[0], {
        merchant_label: "Suggested Mart",
        extraction_status: "failed",
      });

      // After human confirmation, extraction RPC must refuse to overwrite it.
      await asUser(db, USER_A, (tx) =>
        tx.query(
          "select * from public.confirm_receipt_fields($1, 'Final Mart', '2026-05-14', 24500, 'ETB')",
          [receiptId],
        ),
      );
      await expectReject(
        asUser(db, USER_A, (tx) =>
          tx.query(
            "select * from public.record_receipt_extraction_result($1, 'needs_review', 'Overwrite', '2026-05-15', 100, 'ETB')",
            [receiptId],
          ),
        ),
        /already been confirmed/i,
      );
    });
  });

  it("sandbox events leave real payment statuses, transactions, and provider audits unchanged", async (t) => {
    const saved = process.env;
    t.after(() => {
      process.env = saved;
    });
    const secret = "whsec_fictional_simulation_regression_secret";
    process.env = {
      ...process.env,
      NEXT_PUBLIC_SUPABASE_URL: "https://sandbox-webhook.example.test",
      SUPABASE_SECRET_KEY: "sb_secret_fictional_simulation_test_only",
      PAYMENT_PROVIDER_WEBHOOK_SECRET: secret,
    };

    await withDatabase(async (db) => {
      await seedProfile(db, USER_A, "Alice");
      const merchant = await seedMerchant(db, USER_A, "Alice Shop");
      const request = await createPaymentRequest(db, USER_A, merchant, { amountMinor: 25000 });
      const submission = await submitAs(db, null, {
        publicCode: request.public_code,
        provider: "sandbox",
        reference: "SBX-SIMULATION-ONLY",
        amountMinor: 25000,
      });
      const beforeAudits = await db.query("select * from public.audit_events order by id");

      // Any accidental RPC attempt reaches this disposable database. Simulation
      // must succeed without relying on the historical function's privileges.
      const network = t.mock.method(
        globalThis,
        "fetch",
        async (...args: Parameters<typeof fetch>) => {
          const outbound = new Request(...args);
          assert.equal(
            outbound.url,
            "https://sandbox-webhook.example.test/rest/v1/rpc/verify_payment_submission_from_provider",
          );
          const params = (await outbound.json()) as Record<string, unknown>;
          const result = await asServiceRole(db, (tx) =>
            tx.query(
              "select * from public.verify_payment_submission_from_provider($1, $2, $3, $4, $5, $6, $7, $8)",
              [
                params.p_provider_name,
                params.p_provider_event_id,
                params.p_submission_id,
                params.p_amount_minor,
                params.p_currency,
                params.p_settlement_state,
                params.p_provider_reference,
                params.p_payload_hash,
              ],
            ),
          );
          return Response.json(result.rows);
        },
      );

      for (const settlementState of ["settled", "settled", "pending", "failed", "reversed"]) {
        const rawBody = JSON.stringify({
          eventId: "evt_no_financial_side_effects",
          submissionId: submission.submission_id,
          amountMinor: 25000,
          currency: "ETB",
          settlementState,
          providerReference: "SBX-SIMULATION-ONLY",
        });
        const response = await simulateWebhook(
          new Request("http://localhost/api/webhooks/sandbox", {
            method: "POST",
            headers: { [WEBHOOK_SIGNATURE_HEADER]: computeWebhookSignature(rawBody, secret) },
            body: rawBody,
          }),
          { params: Promise.resolve({ provider: "sandbox" }) },
        );
        assert.equal(response.status, 200);
        const result = (await response.json()) as WebhookSimulationResponseDTO;
        assert.equal(result.status, "simulated");
        assert.equal(result.simulationOnly, true);
        assert.equal(result.recordsChanged, false);
      }

      const states = await db.query(
        "select s.status as submission_status, r.status as request_status from public.payment_submissions s join public.payment_requests r on r.id = s.payment_request_id where s.id = $1",
        [submission.submission_id],
      );
      assert.deepEqual(states.rows, [
        { submission_status: "pending_review", request_status: "pending_review" },
      ]);
      const transactions = await db.query("select * from public.transactions");
      assert.equal(transactions.rows.length, 0, "sandbox must not create any transaction");
      const providerAudits = await db.query(
        "select * from public.audit_events where action = 'payment_submission.provider_verified'",
      );
      assert.equal(
        providerAudits.rows.length,
        0,
        "sandbox must not create provider verification audits",
      );
      const afterAudits = await db.query("select * from public.audit_events order by id");
      assert.deepEqual(afterAudits.rows, beforeAudits.rows);
      const events = await db.query("select * from public.provider_webhook_events");
      assert.equal(events.rows.length, 0, "sandbox must not persist provider events");
      assert.equal(network.mock.callCount(), 0, "simulation must not use a database client");

      const reviewed = await reviewAs(db, USER_A, submission.submission_id, "manually_confirmed");
      assert.equal(reviewed.status, "manually_confirmed");
      assert.equal(reviewed.request_status, "manually_confirmed");
    });
  });

  it("provider verification lockdown denies application roles without changing records", async () => {
    await withDatabase(async (db) => {
      await seedProfile(db, USER_A, "Alice");
      const merchant = await seedMerchant(db, USER_A, "Alice Shop");
      const request = await createPaymentRequest(db, USER_A, merchant, { amountMinor: 25000 });
      const submission = await submitAs(db, null, {
        publicCode: request.public_code,
        provider: "sandbox",
        reference: "SBX-LOCKDOWN-001",
        amountMinor: 25000,
      });
      const payloadHash = "a".repeat(64);
      // Existing event data must survive all denied attempts.
      await db.query(
        "insert into public.provider_webhook_events (provider_name, provider_event_id, submission_id, payload_hash) values ('sandbox', 'evt-existing', $1, $2)",
        [submission.submission_id, payloadHash],
      );

      async function snapshot() {
        const records: Array<{ table: string; rows: unknown[] }> = [];
        for (const table of [...FINANCIAL_TABLES, "provider_webhook_events"]) {
          const result = await db.query("select * from public." + table + " order by id");
          records.push({ table, rows: result.rows });
        }
        return records;
      }
      const before = await snapshot();
      const states = await db.query(
        "select s.status as submission_status, r.status as request_status from public.payment_submissions s join public.payment_requests r on r.id = s.payment_request_id where s.id = $1",
        [submission.submission_id],
      );
      assert.deepEqual(states.rows, [
        { submission_status: "pending_review", request_status: "pending_review" },
      ]);

      const tableAttempts: Array<{ sql: string; params?: unknown[] }> = [
        { sql: "select * from public.provider_webhook_events" },
        {
          sql: "insert into public.provider_webhook_events (provider_name, provider_event_id, submission_id, payload_hash) values ('sandbox', 'evt-denied-insert', $1, $2)",
          params: [submission.submission_id, payloadHash],
        },
        {
          sql: "update public.provider_webhook_events set provider_event_id = 'evt-overwritten' where submission_id = $1",
          params: [submission.submission_id],
        },
        {
          sql: "delete from public.provider_webhook_events where submission_id = $1",
          params: [submission.submission_id],
        },
        { sql: "truncate table public.provider_webhook_events" },
      ];

      for (const role of ["anon", "authenticated", "service_role"] as const) {
        const userId = role === "authenticated" ? USER_A : null;
        await assert.rejects(
          asRole(db, role, userId, (tx) =>
            tx.query(
              "select * from public.verify_payment_submission_from_provider('sandbox', 'evt-denied-sandbox', $1, 25000, 'ETB', 'settled', 'SBX-LOCKDOWN-001', $2)",
              [submission.submission_id, payloadHash],
            ),
          ),
          { code: "42501" },
          role + " must not execute the provider verification RPC",
        );
        assert.deepEqual(await snapshot(), before, role + " RPC attempt must not change records");

        for (const attempt of tableAttempts) {
          await assert.rejects(
            asRole(db, role, userId, (tx) => tx.query(attempt.sql, attempt.params)),
            { code: "42501" },
            role + " must not access provider webhook event data: " + attempt.sql,
          );
        }
        assert.deepEqual(
          await snapshot(),
          before,
          role + " table attempts must not change records",
        );

        const execute = await db.query<{ allowed: boolean }>(
          "select has_function_privilege($1::name, 'public.verify_payment_submission_from_provider(text,text,uuid,bigint,text,text,text,text)', 'EXECUTE') as allowed",
          [role],
        );
        assert.equal(execute.rows[0]?.allowed, false);
        const tablePrivileges = await db.query<{ privilege: string; allowed: boolean }>(
          "select privilege, has_table_privilege($1::name, 'public.provider_webhook_events', privilege) as allowed from unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) as privileges(privilege)",
          [role],
        );
        assert.equal(tablePrivileges.rows.length, 7);
        for (const privilege of tablePrivileges.rows) {
          assert.equal(privilege.allowed, false, role + " must not have " + privilege.privilege);
        }
      }

      // PUBLIC is a pseudo-role: inspect its effective default ACL entries.
      const publicPrivileges = await db.query(
        "select acl.privilege_type from pg_proc p cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) acl where p.oid = 'public.verify_payment_submission_from_provider(text,text,uuid,bigint,text,text,text,text)'::regprocedure and acl.grantee = 0 union all select acl.privilege_type from pg_class c cross join lateral aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) acl where c.oid = 'public.provider_webhook_events'::regclass and acl.grantee = 0",
      );
      assert.deepEqual(publicPrivileges.rows, []);

      const reviewed = await reviewAs(db, USER_A, submission.submission_id, "manually_confirmed");
      assert.equal(reviewed.status, "manually_confirmed");
      assert.equal(reviewed.request_status, "manually_confirmed");
      assert.ok(reviewed.transaction_id);
      const manual = await asUser(db, USER_A, (tx) =>
        tx.query<{ source: string }>(
          "select * from public.create_manual_transaction('expense', 'Paper cups after lockdown', 4500, 'ETB', 'Supplies', null)",
        ),
      );
      assert.equal(manual.rows[0]?.source, "manual");
      const ledger = await db.query<{ source: string }>(
        "select source from public.transactions order by id",
      );
      assert.deepEqual(ledger.rows, [{ source: "manual" }, { source: "manual" }]);
      const providerAudits = await db.query(
        "select * from public.audit_events where action = 'payment_submission.provider_verified'",
      );
      assert.deepEqual(providerAudits.rows, []);
    });
  });

  it("provider verification lockdown preserves the function definition, ownership, and SECURITY DEFINER", async () => {
    type FunctionDefinition = {
      oid: string;
      definition: string;
      owner: string;
      security_definer: boolean;
    };
    const definitionSql =
      "select oid::text as oid, pg_get_functiondef(oid) as definition, proowner::text as owner, prosecdef as security_definer from pg_proc where oid = 'public.verify_payment_submission_from_provider(text,text,uuid,bigint,text,text,text,text)'::regprocedure";
    let before: FunctionDefinition[] | undefined;
    const db = await createTestDatabase(undefined, async (legacy) => {
      before = (await legacy.query<FunctionDefinition>(definitionSql)).rows;
      assert.equal(before.length, 1);
      const legacyGrant = await legacy.query<{ allowed: boolean }>(
        "select has_function_privilege('service_role', 'public.verify_payment_submission_from_provider(text,text,uuid,bigint,text,text,text,text)', 'EXECUTE') as allowed",
      );
      assert.equal(legacyGrant.rows[0]?.allowed, true);
    });
    try {
      assert.ok(before, "The lockdown migration must run after the historical RPC migration");
      const after = await db.query<FunctionDefinition>(definitionSql);
      assert.deepEqual(after.rows, before);
      assert.equal(after.rows[0]?.security_definer, true);
    } finally {
      await db.close();
    }
  });
});
