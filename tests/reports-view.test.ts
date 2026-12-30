import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatMoneyMinor } from "../src/lib/payments/format";
import { getReportsSummaryForMerchant, type PaymentsClient } from "../src/lib/payments/service";
import {
  buildReportsSummaryQuery,
  formatReportFilterSummary,
  getPresetDateRange,
  hasActiveReportFilters,
  isValidIsoDateOnly,
} from "../src/lib/reports/query";

const IDENTITY_A = { userId: "11111111-1111-4111-8111-111111111111" };
const MERCHANT_A_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

const merchantARow = {
  id: MERCHANT_A_ID,
  owner_user_id: IDENTITY_A.userId,
  display_name: "Campus Coffee",
  business_type: "Cafe",
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-01T00:00:00.000Z",
};

type RecordedOp = {
  target: string;
  filters: Array<[string, string, unknown]>;
};

function createFakeSummaryClient(
  rows: Array<{
    transaction_type: "income" | "expense";
    source: "manual" | "receipt" | "payment_provider";
    amount_minor: number;
    currency: string;
  }>,
) {
  const ops: RecordedOp[] = [];
  const client = {
    from(table: string) {
      const op: RecordedOp = { target: table, filters: [] };
      ops.push(op);
      const execute = async () =>
        table === "merchants" ? { data: merchantARow, error: null } : { data: rows, error: null };
      const builder = {
        select() {
          return builder;
        },
        eq(column: string, value: unknown) {
          op.filters.push(["eq", column, value]);
          return builder;
        },
        gte(column: string, value: unknown) {
          op.filters.push(["gte", column, value]);
          return builder;
        },
        lte(column: string, value: unknown) {
          op.filters.push(["lte", column, value]);
          return builder;
        },
        order() {
          return builder;
        },
        range() {
          return builder;
        },
        maybeSingle: execute,
        then<TResult1 = unknown, TResult2 = never>(
          onfulfilled?:
            ((value: { data: unknown; error: null }) => TResult1 | PromiseLike<TResult1>) | null,
          onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
        ) {
          return execute().then(onfulfilled, onrejected);
        },
      };
      return builder;
    },
  } as unknown as PaymentsClient;
  return { client, ops };
}

describe("reports query helper and filter validation", () => {
  it("builds empty query when no filters are set", () => {
    const built = buildReportsSummaryQuery({ currency: "", fromDate: "", toDate: "" });
    assert.equal(built.ok, true);
    if (built.ok) {
      assert.equal(built.queryString, "");
      assert.equal(built.hasActiveFilters, false);
      assert.equal(built.normalizedCurrency, null);
      assert.equal(built.fromIso, null);
      assert.equal(built.toIso, null);
    }
    assert.equal(hasActiveReportFilters({ currency: "  ", fromDate: "", toDate: "" }), false);
  });

  it("normalizes currency and converts date-only inputs to exact UTC boundaries", () => {
    const built = buildReportsSummaryQuery({
      currency: "  etb ",
      fromDate: "2026-04-01",
      toDate: "2026-04-30",
    });
    assert.equal(built.ok, true);
    if (!built.ok) return;

    assert.equal(built.hasActiveFilters, true);
    assert.equal(built.normalizedCurrency, "ETB");
    assert.equal(built.fromIso, "2026-04-01T00:00:00.000Z");
    assert.equal(built.toIso, "2026-04-30T23:59:59.999Z");

    const params = new URLSearchParams(built.queryString);
    assert.equal(params.get("currency"), "ETB");
    assert.equal(params.get("from"), "2026-04-01T00:00:00.000Z");
    assert.equal(params.get("to"), "2026-04-30T23:59:59.999Z");

    assert.equal(
      formatReportFilterSummary({
        currency: built.normalizedCurrency,
        from: built.fromIso,
        to: built.toIso,
      }),
      "Currency: ETB · Range: 2026-04-01 to 2026-04-30",
    );
  });

  it("rejects invalid currencies, bad calendar dates, and inverted date ranges", () => {
    assert.equal(isValidIsoDateOnly("2026-02-28"), true);
    assert.equal(isValidIsoDateOnly("2026-02-31"), false);
    assert.equal(isValidIsoDateOnly("2026-13-01"), false);

    assert.equal(buildReportsSummaryQuery({ currency: "ET", fromDate: "", toDate: "" }).ok, false);
    assert.equal(buildReportsSummaryQuery({ currency: "12A", fromDate: "", toDate: "" }).ok, false);
    assert.equal(
      buildReportsSummaryQuery({ currency: "", fromDate: "2026-02-31", toDate: "" }).ok,
      false,
    );
    assert.equal(
      buildReportsSummaryQuery({ currency: "", fromDate: "2026-05-10", toDate: "2026-05-01" }).ok,
      false,
    );
  });

  it("computes deterministic UTC date presets", () => {
    const now = new Date("2026-05-15T12:00:00.000Z");
    assert.deepEqual(getPresetDateRange("all_time", now), { fromDate: "", toDate: "" });
    assert.deepEqual(getPresetDateRange("this_month", now), {
      fromDate: "2026-05-01",
      toDate: "2026-05-15",
    });
    assert.deepEqual(getPresetDateRange("last_30_days", now), {
      fromDate: "2026-04-16",
      toDate: "2026-05-15",
    });
    assert.deepEqual(getPresetDateRange("this_year", now), {
      fromDate: "2026-01-01",
      toDate: "2026-05-15",
    });
  });
});

describe("reports summary API contract and minor-unit rendering", () => {
  it("forwards currency and date filters and separates manual vs provider vs receipt income", async () => {
    const { client, ops } = createFakeSummaryClient([
      { transaction_type: "income", source: "manual", amount_minor: 12550, currency: "ETB" },
      {
        transaction_type: "income",
        source: "payment_provider",
        amount_minor: 8000,
        currency: "ETB",
      },
      { transaction_type: "income", source: "receipt", amount_minor: 2000, currency: "ETB" },
      { transaction_type: "expense", source: "manual", amount_minor: 30000, currency: "ETB" },
      {
        transaction_type: "income",
        source: "payment_provider",
        amount_minor: 500,
        currency: "USD",
      },
    ]);

    const built = buildReportsSummaryQuery({
      currency: "etb",
      fromDate: "2026-05-01",
      toDate: "2026-05-31",
    });
    assert.equal(built.ok, true);
    if (!built.ok) return;

    const params = Object.fromEntries(new URLSearchParams(built.queryString).entries());
    const result = await getReportsSummaryForMerchant(client, IDENTITY_A, params);
    assert.equal(result.ok, true);
    if (!result.ok) return;

    const txOp = ops.find((op) => op.target === "transactions");
    assert.deepEqual(txOp?.filters, [
      ["eq", "merchant_id", MERCHANT_A_ID],
      ["eq", "currency", "ETB"],
      ["gte", "occurred_at", "2026-05-01T00:00:00.000Z"],
      ["lte", "occurred_at", "2026-05-31T23:59:59.999Z"],
    ]);

    const etb = result.data.byCurrency.find((item) => item.currency === "ETB");
    assert.ok(etb);
    assert.equal(etb.incomeMinor, 22550);
    assert.equal(etb.expenseMinor, 30000);
    assert.equal(etb.netMinor, -7450);
    assert.equal(etb.manualIncomeMinor, 12550);
    assert.equal(etb.providerIncomeMinor, 8000);
    assert.equal(etb.receiptIncomeMinor, 2000);
    assert.equal(etb.transactionCount, 4);

    assert.equal(formatMoneyMinor(etb.incomeMinor, etb.currency), "ETB 225.50");
    assert.equal(formatMoneyMinor(etb.expenseMinor, etb.currency), "ETB 300.00");
    assert.equal(formatMoneyMinor(etb.netMinor, etb.currency), "-ETB 74.50");
  });

  it("handles empty summary results cleanly", async () => {
    const { client } = createFakeSummaryClient([]);
    const result = await getReportsSummaryForMerchant(client, IDENTITY_A, {});
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.data.totalTransactions, 0);
      assert.deepEqual(result.data.byCurrency, []);
    }
  });
});
