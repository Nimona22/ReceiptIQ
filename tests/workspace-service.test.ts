import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { profileInputSchema, merchantInputSchema } from "../src/lib/auth/validation";
import {
  buildMerchantInsertPayload,
  buildProfileInsertPayload,
  loadWorkspace,
  onboardMerchant,
  saveProfile,
  updateMerchant,
  type WorkspaceClient,
} from "../src/lib/workspace/service";

type TerminalResponse = {
  data: unknown;
  error: { code?: string; message?: string } | null;
};

type RecordedQuery = {
  table: string;
  action?: "select" | "insert" | "update";
  payload?: unknown;
  columns?: string;
  filters: Array<[string, unknown]>;
  options?: unknown;
};

function createFakeWorkspaceClient(handler: (query: RecordedQuery) => TerminalResponse) {
  const queries: RecordedQuery[] = [];

  const client = {
    from(table: string) {
      const query: RecordedQuery = { table, filters: [] };
      queries.push(query);
      const builder = {
        select(columns: string) {
          query.columns = columns;
          if (!query.action) query.action = "select";
          return builder;
        },
        insert(payload: unknown) {
          query.action = "insert";
          query.payload = payload;
          return builder;
        },
        update(payload: unknown) {
          query.action = "update";
          query.payload = payload;
          return builder;
        },
        eq(column: string, value: unknown) {
          query.filters.push([column, value]);
          return builder;
        },
        single: async () => handler(query),
        maybeSingle: async () => handler(query),
      };
      return builder;
    },
  } as unknown as WorkspaceClient;

  return { client, queries };
}

const identityA = { userId: "11111111-1111-4111-8111-111111111111" };
const identityB = { userId: "22222222-2222-4222-8222-222222222222" };

const profileRow = {
  id: identityA.userId,
  display_name: "Campus Store",
  role: "customer",
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-01T00:00:00.000Z",
};

const merchantRow = {
  id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  owner_user_id: identityA.userId,
  display_name: "Campus Store",
  business_type: "Cafe",
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-01T00:00:00.000Z",
};

describe("ReceiptIQ workspace service", () => {
  it("derives profile insert id and merchant owner from the verified identity and never sends role", () => {
    const profilePayload = buildProfileInsertPayload(
      identityA,
      "Campus Store",
      "2026-01-02T00:00:00.000Z",
    );
    assert.deepEqual(profilePayload, {
      id: identityA.userId,
      display_name: "Campus Store",
      updated_at: "2026-01-02T00:00:00.000Z",
    });
    assert.equal("role" in profilePayload, false);

    const merchantPayload = buildMerchantInsertPayload(identityA, "Campus Store", "Cafe");
    assert.deepEqual(merchantPayload, {
      owner_user_id: identityA.userId,
      display_name: "Campus Store",
      business_type: "Cafe",
    });

    // Even if a caller supplies a role or owner id to the input schema, it is
    // rejected rather than trusted.
    assert.equal(
      profileInputSchema.safeParse({ displayName: "Campus Store", role: "merchant" }).success,
      false,
    );
    assert.equal(
      merchantInputSchema.safeParse({
        displayName: "Campus Store",
        businessType: "Cafe",
        owner_user_id: identityB.userId,
      }).success,
      false,
    );
  });

  it("creates a profile with an insert scoped to the verified identity", async () => {
    const { client, queries } = createFakeWorkspaceClient((query) => {
      if (query.action === "insert") return { data: profileRow, error: null };
      return { data: null, error: { message: "unexpected query" } };
    });

    const result = await saveProfile(
      client,
      identityA,
      { displayName: "Campus Store" },
      "2026-01-02T00:00:00.000Z",
    );

    assert.equal(result.ok, true);
    assert.equal(queries.length, 1);
    assert.equal(queries[0]?.table, "profiles");
    assert.equal(queries[0]?.action, "insert");
    assert.deepEqual(queries[0]?.payload, {
      id: identityA.userId,
      display_name: "Campus Store",
      updated_at: "2026-01-02T00:00:00.000Z",
    });
    assert.equal("role" in (queries[0]?.payload as Record<string, unknown>), false);
  });

  it("updates an existing profile only after a duplicate insert, using mutable columns", async () => {
    const { client, queries } = createFakeWorkspaceClient((query) => {
      if (query.action === "insert") {
        return { data: null, error: { code: "23505", message: "duplicate key" } };
      }
      if (query.action === "update") {
        return {
          data: {
            ...profileRow,
            display_name: "Campus Store Updated",
            updated_at: "2026-01-03T00:00:00.000Z",
          },
          error: null,
        };
      }
      return { data: null, error: { message: "unexpected query" } };
    });

    const result = await saveProfile(
      client,
      identityA,
      { displayName: "Campus Store Updated" },
      "2026-01-03T00:00:00.000Z",
    );

    assert.equal(result.ok, true);
    assert.equal(queries.length, 2);
    assert.equal(queries[0]?.action, "insert");
    assert.equal(queries[1]?.action, "update");
    assert.deepEqual(queries[1]?.filters, [["id", identityA.userId]]);
    assert.deepEqual(queries[1]?.payload, {
      display_name: "Campus Store Updated",
      updated_at: "2026-01-03T00:00:00.000Z",
    });
    assert.equal("id" in (queries[1]?.payload as Record<string, unknown>), false);
    assert.equal("role" in (queries[1]?.payload as Record<string, unknown>), false);
  });

  it("rejects invalid or extra profile fields before calling the database", async () => {
    const { client, queries } = createFakeWorkspaceClient(() => ({
      data: profileRow,
      error: null,
    }));
    const result = await saveProfile(client, identityA, {
      displayName: "Campus Store",
      role: "merchant",
    } as unknown as { displayName: unknown });
    assert.equal(result.ok, false);
    assert.equal(queries.length, 0);
  });

  it("onboards a merchant idempotently: existing workspace returned without insert", async () => {
    const { client, queries } = createFakeWorkspaceClient((query) => {
      if (query.action === "select") return { data: merchantRow, error: null };
      return { data: null, error: { message: "should not insert" } };
    });

    const result = await onboardMerchant(client, identityA, {
      displayName: "Campus Store",
      businessType: "Cafe",
    });

    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.idempotent, true);
      assert.equal(result.data.owner_user_id, identityA.userId);
    }
    assert.equal(
      queries.some((query) => query.action === "insert"),
      false,
    );
    assert.deepEqual(queries[0]?.filters, [["owner_user_id", identityA.userId]]);
  });

  it("onboards a merchant with owner derived from identity and handles concurrent unique violations", async () => {
    let selectCount = 0;
    const { client, queries } = createFakeWorkspaceClient((query) => {
      if (query.action === "select") {
        selectCount += 1;
        return selectCount === 1 ? { data: null, error: null } : { data: merchantRow, error: null };
      }
      if (query.action === "insert") {
        return { data: null, error: { code: "23505", message: "duplicate key" } };
      }
      return { data: null, error: { message: "unexpected" } };
    });

    const result = await onboardMerchant(client, identityA, {
      displayName: "Campus Store",
      businessType: "Cafe",
    });

    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.idempotent, true);
      assert.equal(result.data.owner_user_id, identityA.userId);
    }
    const insert = queries.find((query) => query.action === "insert");
    assert.ok(insert);
    assert.deepEqual(insert.payload, {
      owner_user_id: identityA.userId,
      display_name: "Campus Store",
      business_type: "Cafe",
    });
    assert.equal(selectCount, 2);
  });

  it("onboards a merchant on first attempt and reports missing-profile foreign key errors", async () => {
    const created = createFakeWorkspaceClient((query) => {
      if (query.action === "select") return { data: null, error: null };
      return { data: merchantRow, error: null };
    });

    const result = await onboardMerchant(created.client, identityA, {
      displayName: "Campus Store",
      businessType: "  Cafe  ",
    });
    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.idempotent, false);
    const insert = created.queries.find((query) => query.action === "insert");
    assert.deepEqual(insert?.payload, {
      owner_user_id: identityA.userId,
      display_name: "Campus Store",
      business_type: "Cafe",
    });

    const missingProfile = createFakeWorkspaceClient((query) => {
      if (query.action === "select") return { data: null, error: null };
      return { data: null, error: { code: "23503", message: "foreign key" } };
    });
    const fkResult = await onboardMerchant(missingProfile.client, identityA, {
      displayName: "Campus Store",
      businessType: "",
    });
    assert.equal(fkResult.ok, false);
    assert.match(fkResult.ok ? "" : fkResult.message, /profile/i);
  });

  it("updates only the authenticated owner's merchant and never sends owner_user_id", async () => {
    const { client, queries } = createFakeWorkspaceClient(() => ({
      data: merchantRow,
      error: null,
    }));

    const result = await updateMerchant(
      client,
      identityA,
      { displayName: "Updated Store", businessType: "Printing" },
      "2026-01-04T00:00:00.000Z",
    );

    assert.equal(result.ok, true);
    const query = queries[0];
    assert.equal(query?.action, "update");
    assert.deepEqual(query?.filters, [["owner_user_id", identityA.userId]]);
    const payload = query?.payload as Record<string, unknown>;
    assert.equal(payload.display_name, "Updated Store");
    assert.equal(payload.business_type, "Printing");
    assert.equal(payload.updated_at, "2026-01-04T00:00:00.000Z");
    assert.equal("owner_user_id" in payload, false);
    assert.equal("id" in payload, false);
  });

  it("returns a safe error when updating a missing merchant workspace", async () => {
    const { client } = createFakeWorkspaceClient(() => ({ data: null, error: null }));
    const result = await updateMerchant(client, identityA, {
      displayName: "Updated Store",
      businessType: "",
    });
    assert.equal(result.ok, false);
    assert.match(result.ok ? "" : result.message, /couldn't find/i);
  });

  it("loads own profile and merchant scoped by verified identity", async () => {
    const { client, queries } = createFakeWorkspaceClient((query) => {
      if (query.table === "profiles") return { data: profileRow, error: null };
      return { data: merchantRow, error: null };
    });

    const result = await loadWorkspace(client, identityA);
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.deepEqual(result.profile, profileRow);
      assert.deepEqual(result.merchant, merchantRow);
    }
    const profileQuery = queries.find((query) => query.table === "profiles");
    const merchantQuery = queries.find((query) => query.table === "merchants");
    assert.deepEqual(profileQuery?.filters, [["id", identityA.userId]]);
    assert.deepEqual(merchantQuery?.filters, [["owner_user_id", identityA.userId]]);
  });

  it("returns a generic load error when profile or merchant queries fail", async () => {
    const { client } = createFakeWorkspaceClient((query) => {
      if (query.table === "profiles") return { data: null, error: { message: "secret db detail" } };
      return { data: null, error: null };
    });
    const result = await loadWorkspace(client, identityA);
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.doesNotMatch(result.message, /secret db detail/i);
    }
  });
});
