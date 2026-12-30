import assert from "node:assert/strict";
import { it, mock } from "node:test";
import { execFileSync } from "node:child_process";
import {
  parseDecimalToMinorUnits,
  formatMoneyMinor,
  formatLocalDateTime,
  getApiErrorMessage,
  initialsFromLabel,
  getEffectiveStatus,
} from "../src/lib/payments/format";
import {
  amountMinorSchema,
  createEvidenceUploadUrlSchema,
  currencySchema,
  listTransactionsQuerySchema,
  reportsSummaryQuerySchema,
  firstValidationMessage,
} from "../src/lib/payments/validation";
import {
  createAdminSupabaseClient,
  getSupabaseAdminConfig,
  isSupabaseAdminConfigured,
} from "../src/lib/supabase/admin";
import { mapDatabaseQueryError, mapWorkflowRpcError } from "../src/lib/payments/errors";
import { receiptDateSchema } from "../src/lib/receipts/validation";

it("preserves exact ETB minor units at the minimum and maximum", () => {
  for (const [value, minor] of [
    ["0.01", 1],
    ["001.1", 110],
    [" 19.99 ", 1999],
    ["10000000", 1000000000],
  ] as const) {
    assert.deepEqual(parseDecimalToMinorUnits(value), { ok: true, minor });
  }
  for (const invalid of ["", "0", "0.001", "-10", "12e3", "10000000.01"]) {
    assert.equal(parseDecimalToMinorUnits(invalid).ok, false);
  }
  assert.equal(formatMoneyMinor(-12501), "-ETB 125.01");
  assert.equal(formatMoneyMinor(1), "ETB 0.01");
});

it("keeps privileged configuration server-only and validates configuration without network access", (t) => {
  const saved = process.env;
  const windowDescriptor = Object.getOwnPropertyDescriptor(globalThis, "window");
  t.after(() => {
    process.env = saved;
    if (windowDescriptor) Object.defineProperty(globalThis, "window", windowDescriptor);
    else Reflect.deleteProperty(globalThis, "window");
  });
  process.env = { NODE_ENV: "test" };
  assert.equal(isSupabaseAdminConfigured(), false);
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.test";
  process.env.SUPABASE_SECRET_KEY = "sb_secret_fictional_test_only";
  assert.equal(isSupabaseAdminConfigured(), true);
  assert.equal(getSupabaseAdminConfig().url, "https://example.test");
  assert.ok(createAdminSupabaseClient().storage);
  for (const url of ["file:///test", "not-a-url"]) {
    process.env.NEXT_PUBLIC_SUPABASE_URL = url;
    assert.throws(getSupabaseAdminConfig, /http\(s\) URL/);
  }
  Object.defineProperty(globalThis, "window", { configurable: true, value: {} });
  assert.throws(getSupabaseAdminConfig, /only be used on the server/);
});

it("rejects privileged keys in public configuration and accepts fictional publishable/anon keys", () => {
  const configModule = require.resolve("../src/lib/supabase/config");
  const jwt = (payload: unknown) =>
    "fixture." + Buffer.from(JSON.stringify(payload)).toString("base64url") + ".fixture";
  const fixtures = [
    { key: "sb_secret_fictional", url: "https://example.test", ok: false },
    { key: jwt({ role: "service_role" }), url: "https://example.test", ok: false },
    { key: jwt({ role: "anon" }), url: "https://example.test", ok: true },
    { key: "sb_publishable_fictional", url: "https://example.test", ok: true },
    { key: "sb_publishable_fictional", url: "file:///test", ok: false },
    { key: "", url: "https://example.test", ok: false },
  ];
  for (const fixture of fixtures) {
    const output = execFileSync(
      process.execPath,
      [
        "--enable-source-maps",
        "-e",
        'const c = require(process.argv[1]); try { c.getSupabaseConfig(); process.stdout.write("valid"); } catch { process.stdout.write("invalid"); }',
        configModule,
      ],
      {
        encoding: "utf8",
        env: {
          ...process.env,
          NEXT_PUBLIC_SUPABASE_URL: fixture.url,
          NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: fixture.key,
        },
      },
    );
    assert.equal(output, fixture.ok ? "valid" : "invalid");
  }
});

it("keeps raw database errors and sensitive values out of public error messages", () => {
  const sensitive = "fictional-private-receipt-path-and-secret";
  for (const context of [
    "submission",
    "review",
    "public_lookup",
    "transaction",
    "receipt",
  ] as const) {
    for (const code of ["23505", "55000", "P0002", "22023", "22P02", "28000", "42501", "XX000"]) {
      const result = mapWorkflowRpcError({ code, message: sensitive }, context);
      assert.equal(JSON.stringify(result).includes(sensitive), false);
      assert.ok(result.status >= 400);
    }
  }
  for (const code of ["23505", "42501", "PGRST116", "XX000"]) {
    assert.equal(
      JSON.stringify(mapDatabaseQueryError({ code, message: sensitive }, "Safe fallback")).includes(
        sensitive,
      ),
      false,
    );
  }
  assert.equal(mapWorkflowRpcError(undefined, "review").status, 500);
  const safe = mapWorkflowRpcError(
    { code: "22023", message: "provider amount does not match: " + sensitive },
    "review",
  );
  assert.match(safe.message, /does not match/);
  assert.equal(safe.message.includes(sensitive), false);
});

it("handles currency formatting and invalid display data safely", () => {
  assert.equal(formatMoneyMinor(12501, " usd "), "USD 125.01");
  assert.equal(formatMoneyMinor(12501, "invalid"), "ETB 125.01");
  assert.equal(formatLocalDateTime("invalid"), "invalid");
  assert.ok(formatLocalDateTime("2026-01-01T00:00:00Z"));
  assert.equal(getApiErrorMessage({ error: { message: "Safe error" } }, "fallback"), "Safe error");
  for (const payload of [
    null,
    5,
    {},
    { error: null },
    { error: {} },
    { error: { message: " " } },
  ]) {
    assert.equal(getApiErrorMessage(payload, "fallback"), "fallback");
  }
  assert.equal(initialsFromLabel("  First Second Third  "), "FS");
  assert.equal(initialsFromLabel("!@#"), "?");
  const formatter = mock.method(Intl, "NumberFormat", () => {
    throw new Error("unavailable");
  });
  try {
    assert.equal(formatMoneyMinor(12501), "ETB 125.01");
  } finally {
    formatter.mock.restore();
  }
});

it("validates transaction filters and optional timestamps at the server boundary", () => {
  for (const page of [null, undefined, "", " ", 2, "2"]) {
    assert.equal(listTransactionsQuerySchema.safeParse({ page }).success, true);
  }
  for (const page of [true, "1e3", "-1", "1.5", [], {}, 0, "10001"]) {
    assert.equal(listTransactionsQuerySchema.safeParse({ page }).success, false);
  }
  const from = "2026-01-02T00:00:00Z";
  const to = "2026-01-01T00:00:00Z";
  for (const schema of [listTransactionsQuerySchema, reportsSummaryQuerySchema]) {
    assert.equal(schema.safeParse({ from, to }).success, false);
    assert.equal(schema.safeParse({ from: to, to: from }).success, true);
    assert.equal(schema.safeParse({ from: "", to: " " }).success, true);
  }
  const invalid = currencySchema.safeParse("invalid");
  assert.equal(invalid.success, false);
  if (!invalid.success) assert.ok(firstValidationMessage(invalid.error));
  assert.equal(getEffectiveStatus("expired", null), "expired");
  assert.equal(getEffectiveStatus("created", "invalid"), "created");
});

it("expires an open request at its deadline without changing a terminal decision", () => {
  const deadline = "2026-01-01T00:00:00Z";
  const now = Date.parse(deadline);
  assert.equal(getEffectiveStatus("created", deadline, now - 1), "created");
  assert.equal(getEffectiveStatus("created", deadline, now), "expired");
  assert.equal(getEffectiveStatus("manually_confirmed", deadline, now), "manually_confirmed");
  assert.equal(getEffectiveStatus("created", null, now), "created");
});

it("rejects unsafe amounts and distinguishes missing values from incorrect types", () => {
  for (const input of [NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, 0, -1, 1.23, "10"]) {
    assert.equal(amountMinorSchema.safeParse(input).success, false);
  }
  assert.match(amountMinorSchema.safeParse(undefined).error?.issues[0]?.message ?? "", /required/i);
  assert.match(
    amountMinorSchema.safeParse("10").error?.issues[0]?.message ?? "",
    /positive integer/i,
  );
  assert.match(currencySchema.safeParse(undefined).error?.issues[0]?.message ?? "", /required/i);
  assert.equal(
    createEvidenceUploadUrlSchema.safeParse({ contentType: "image/png", fileSizeBytes: 1.5 })
      .success,
    false,
  );
  assert.equal(receiptDateSchema.safeParse("2024-02-29").success, true);
  assert.equal(receiptDateSchema.safeParse("2025-02-29").success, false);
});

it("refuses browser keys for privileged storage and keeps their value out of errors", (t) => {
  const saved = process.env;
  t.after(() => {
    process.env = saved;
  });
  process.env = { NODE_ENV: "test", NEXT_PUBLIC_SUPABASE_URL: "https://example.test" };
  assert.throws(getSupabaseAdminConfig, /not configured/);
  for (const key of ["sb_publishable_fictional", "fixture.eyJyb2xlIjoiYW5vbiJ9.fixture"]) {
    process.env.SUPABASE_SECRET_KEY = key;
    assert.throws(getSupabaseAdminConfig, (error) => {
      assert.ok(error instanceof Error);
      assert.match(error.message, /publishable|anon key/);
      assert.ok(!error.message.includes(key));
      return true;
    });
  }
});
