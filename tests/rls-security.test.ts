import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { describe, it } from "node:test";
import { PGlite, type Transaction } from "@electric-sql/pglite";

const requireFromHere = createRequire(__filename);
// PGlite's contrib subpath has ESM-only type metadata, so load its CJS build
// through createRequire for the CommonJS test runner.
const { pgcrypto } = requireFromHere("@electric-sql/pglite/contrib/pgcrypto") as { pgcrypto: unknown };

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

-- Supabase's public schema default privileges grant table access to client
-- roles; migrations must revoke/limit them explicitly.
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on sequences to anon, authenticated;
alter default privileges in schema public grant all on functions to anon, authenticated;
`;

async function createTestDatabase(): Promise<PGlite> {
  const db = new PGlite({ extensions: { pgcrypto } as never });
  await db.exec(SUPABASE_BASELINE_SQL);

  const migrationsDir = path.join(process.cwd(), "supabase", "migrations");
  const migrationFiles = fs
    .readdirSync(migrationsDir)
    .filter((file) => file.endsWith(".sql"))
    .sort();

  for (const file of migrationFiles) {
    const sql = fs.readFileSync(path.join(migrationsDir, file), "utf8");
    await db.exec(sql);
  }

  await db.query(
    "insert into auth.users (id, email) values ($1, $2), ($3, $4), ($5, $6)",
    [USER_A, "alice@example.test", USER_B, "bob@example.test", USER_C, "carol@example.test"],
  );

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
  role: "anon" | "authenticated",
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

async function seedProfile(db: PGlite, id: string, displayName: string): Promise<void> {
  await db.query("insert into public.profiles (id, display_name) values ($1, $2)", [id, displayName]);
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

describe("ReceiptIQ Phase 1A database security (real Postgres RLS via PGlite)", () => {
  it("enables RLS everywhere and leaves financial tables with no policies or client privileges", async () => {
    await withDatabase(async (db) => {
      const tables = [
        "profiles",
        "merchants",
        ...FINANCIAL_TABLES,
      ];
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

      const policiesFor = (table: string) => policyRows.rows.filter((row) => row.tablename === table);

      for (const table of FINANCIAL_TABLES) {
        assert.equal(policiesFor(table).length, 0, `${table} must have no policies in Phase 1A`);
      }

      const profilePolicies = policiesFor("profiles");
      assert.equal(profilePolicies.length, 3);
      for (const policy of profilePolicies) {
        const roles = Array.isArray(policy.roles) ? policy.roles : [policy.roles];
        assert.ok(roles.includes("authenticated"), `${policy.policyname} should target authenticated only`);
        assert.ok(!roles.includes("anon"), `${policy.policyname} must not target anon`);
        assert.ok(!roles.includes("public"), `${policy.policyname} must not target public`);
        assert.ok((policy.qual ?? "").includes("auth.uid()") || (policy.with_check ?? "").includes("auth.uid()"));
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

      // No client role (anon/authenticated) has table privileges on financial tables.
      const privileges = await db.query<{ table_name: string; role_name: string; privilege: string }>(
        `select t.table_name, r.role_name, p.privilege
         from (values
           ('payment_requests'),
           ('payment_submissions'),
           ('receipts'),
           ('transactions'),
           ('audit_events')
         ) as t(table_name)
         cross join (values ('anon'), ('authenticated')) as r(role_name)
         cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) as p(privilege)
         where has_table_privilege(r.role_name, format('public.%I', t.table_name), p.privilege)`,
      );
      assert.deepEqual(privileges.rows, []);

      // anon has no privileges at all on the Phase 1A tables either.
      const anonPrivileges = await db.query<{ table_name: string }>(
        `select t.table_name
         from (values ('profiles'), ('merchants')) as t(table_name)
         where has_table_privilege('anon', format('public.%I', t.table_name), 'SELECT')
            or has_table_privilege('anon', format('public.%I', t.table_name), 'INSERT')
            or has_table_privilege('anon', format('public.%I', t.table_name), 'UPDATE')
            or has_table_privilege('anon', format('public.%I', t.table_name), 'DELETE')`,
      );
      assert.deepEqual(anonPrivileges.rows, []);
    });
  });

  it("profiles: creates idempotently, blocks self-promotion, and isolates users A and B", async () => {
    await withDatabase(async (db) => {
      await expectReject(asAnon(db, (tx) => tx.query("select * from public.profiles")), /permission denied/i);
      await expectReject(
        asAnon(db, (tx) => tx.query("insert into public.profiles (id, display_name) values ($1, $2)", [USER_A, "Anon"])),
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

      // Exact PostgREST merge-upsert used by src/lib/workspace/service.ts:
      // `resolution=merge-duplicates` sets every supplied column including `id`.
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
          tx.query("insert into public.profiles (id, display_name) values ($1, $2)", [USER_A, "Duplicate"]),
        ),
        /duplicate key|unique constraint/i,
      );

      // Cannot self-promote via insert or update.
      await expectReject(
        asUser(db, USER_C, (tx) =>
          tx.query("insert into public.profiles (id, display_name, role) values ($1, $2, 'merchant')", [
            USER_C,
            "Carol",
          ]),
        ),
        /permission denied/i,
      );
      await expectReject(
        asUser(db, USER_A, (tx) => tx.query("update public.profiles set role = 'merchant' where id = $1", [USER_A])),
        /permission denied/i,
      );
      await expectReject(
        asUser(db, USER_A, (tx) => tx.query("update public.profiles set role = 'admin' where id = $1", [USER_A])),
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
          tx.query("insert into public.profiles (id, display_name) values ($1, $2)", [USER_B, "Fake Bob"]),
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
        tx.query("update public.profiles set display_name = 'Hacked' where id = $1 returning id", [USER_B]),
      );
      assert.equal(updateB.rows.length, 0);

      const bProfile = await asUser(db, USER_B, (tx) =>
        tx.query<{ display_name: string }>("select display_name from public.profiles where id = $1", [USER_B]),
      );
      assert.equal(bProfile.rows[0]?.display_name, "Bob");
    });
  });

  it("merchants: enforces owner-only reads/updates, owner insert binding, and prevents owner transfer", async () => {
    await withDatabase(async (db) => {
      await seedProfile(db, USER_A, "Alice");
      await seedProfile(db, USER_B, "Bob");

      await expectReject(asAnon(db, (tx) => tx.query("select * from public.merchants")), /permission denied/i);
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
        tx.query<{ id: string; owner_user_id: string; display_name: string; business_type: string | null }>(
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
        tx.query("update public.merchants set display_name = 'Hacked' where id = $1 returning id", [merchantB]),
      );
      assert.equal(updateOther.rows.length, 0);
      const merchantBAfter = await asUser(db, USER_B, (tx) =>
        tx.query<{ display_name: string }>("select display_name from public.merchants where id = $1", [merchantB]),
      );
      assert.equal(merchantBAfter.rows[0]?.display_name, "Bob Shop");

      // User A cannot transfer ownership of their own workspace to User B.
      await expectReject(
        asUser(db, USER_A, (tx) =>
          tx.query("update public.merchants set owner_user_id = $1 where id = $2", [USER_B, merchantA]),
        ),
        /permission denied|row-level security/i,
      );
      const ownerAfter = await asUser(db, USER_A, (tx) =>
        tx.query<{ owner_user_id: string }>("select owner_user_id from public.merchants where id = $1", [merchantA]),
      );
      assert.equal(ownerAfter.rows[0]?.owner_user_id, USER_A);

      // Deleting workspaces is not permitted for client roles in Phase 1A.
      await expectReject(
        asUser(db, USER_A, (tx) => tx.query("delete from public.merchants where id = $1", [merchantA])),
        /permission denied/i,
      );
    });
  });

  it("financial tables reject real select/insert/update/delete attempts by anon and authenticated users", async () => {
    await withDatabase(async (db) => {
      for (const table of FINANCIAL_TABLES) {
        for (const role of ["anon", "authenticated"] as const) {
          const runAs = <T>(fn: (tx: Transaction) => Promise<T>) =>
            role === "anon" ? asAnon(db, fn) : asUser(db, USER_A, fn);

          await expectReject(runAs((tx) => tx.query(`select * from public.${table} limit 1`)), /permission denied/i);
          await expectReject(
            runAs((tx) => tx.query(`insert into public.${table} (id) values (gen_random_uuid())`)),
            /permission denied/i,
          );
          await expectReject(
            runAs((tx) => tx.query(`update public.${table} set id = id where false`)),
            /permission denied/i,
          );
          await expectReject(runAs((tx) => tx.query(`delete from public.${table} where false`)), /permission denied/i);
        }
      }
    });
  });
});
