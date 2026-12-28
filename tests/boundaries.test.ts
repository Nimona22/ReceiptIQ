import assert from "node:assert/strict";
import { it } from "node:test";
import { parseDecimalToMinorUnits, formatMoneyMinor, getEffectiveStatus } from "../src/lib/payments/format";
import { amountMinorSchema, createEvidenceUploadUrlSchema, currencySchema } from "../src/lib/payments/validation";
import { getSupabaseAdminConfig } from "../src/lib/supabase/admin";
import { receiptDateSchema } from "../src/lib/receipts/validation";

it("preserves exact ETB minor units at the minimum and maximum", () => {
  for (const [value, minor] of [["0.01", 1], ["001.1", 110], [" 19.99 ", 1999], ["10000000", 1000000000]] as const) {
    assert.deepEqual(parseDecimalToMinorUnits(value), { ok: true, minor });
  }
  for (const invalid of ["", "0", "0.001", "-10", "12e3", "10000000.01"]) {
    assert.equal(parseDecimalToMinorUnits(invalid).ok, false);
  }
  assert.equal(formatMoneyMinor(-12501), "-ETB 125.01");
  assert.equal(formatMoneyMinor(1), "ETB 0.01");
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
  assert.match(amountMinorSchema.safeParse("10").error?.issues[0]?.message ?? "", /positive integer/i);
  assert.match(currencySchema.safeParse(undefined).error?.issues[0]?.message ?? "", /required/i);
  assert.equal(createEvidenceUploadUrlSchema.safeParse({contentType:"image/png",fileSizeBytes:1.5}).success,false);
  assert.equal(receiptDateSchema.safeParse("2024-02-29").success, true);
  assert.equal(receiptDateSchema.safeParse("2025-02-29").success, false);
});

it("refuses browser keys for privileged storage and keeps their value out of errors", (t) => {
  const saved = process.env;
  t.after(() => { process.env = saved; });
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
