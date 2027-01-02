import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatMoneyMinor } from "../src/lib/payments/format";
import {
  getReportsSummaryForMerchant,
  type PaymentsClient,
  type ReportsSummaryDTO,
} from "../src/lib/payments/service";
import {
  buildReportsSummaryQuery,
  formatReportFilterSummary,
  getPresetDateRange,
  hasActiveReportFilters,
  isValidIsoDateOnly,
} from "../src/lib/reports/query";
import { ReportsSummaryRequester, type ReportsFetch } from "../src/lib/reports/summary-request";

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

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
};

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

type UiSnapshot = {
  summary: ReportsSummaryDTO | null;
  pendingCount: number | undefined;
  loading: boolean;
  error: string | null;
};

function queryFor(fromDate: string, toDate: string): string {
  const built = buildReportsSummaryQuery({ currency: "", fromDate, toDate });
  assert.equal(built.ok, true);
  return built.ok ? built.queryString : "";
}

function summaryFor(from: string, to: string): ReportsSummaryDTO {
  return {
    byCurrency: [
      {
        currency: "ETB",
        incomeMinor: 12500,
        expenseMinor: 2500,
        netMinor: 10000,
        manualIncomeMinor: 12500,
        providerIncomeMinor: 0,
        receiptIncomeMinor: 0,
        transactionCount: 2,
        incomeCount: 1,
        expenseCount: 1,
      },
    ],
    totalTransactions: 2,
    filters: { currency: null, from, to },
  };
}

function createRequesterHarness(fetchImpl: ReportsFetch) {
  const requester = new ReportsSummaryRequester(fetchImpl);
  const snapshots: UiSnapshot[] = [];
  let state: UiSnapshot = {
    summary: null,
    pendingCount: undefined,
    loading: true,
    error: null,
  };

  const handlers = {
    onSuccess(summary: ReportsSummaryDTO, pendingCount?: number) {
      state = {
        ...state,
        summary,
        pendingCount: pendingCount === undefined ? state.pendingCount : pendingCount,
      };
      snapshots.push({ ...state });
    },
    onError(message: string) {
      state = { ...state, summary: null, error: message };
      snapshots.push({ ...state });
    },
    onSettled() {
      state = { ...state, loading: false };
      snapshots.push({ ...state });
    },
  };

  function start(queryString: string) {
    state = { ...state, loading: true, error: null };
    snapshots.push({ ...state });
    return requester.load(queryString, handlers);
  }

  return { requester, start, snapshots, getState: () => state };
}

function createSummaryRaceFetch() {
  const monthResponse = createDeferred<Response>();
  const yearResponse = createDeferred<Response>();
  let monthSignal: AbortSignal | null | undefined;
  let yearSignal: AbortSignal | null | undefined;

  const fetchImpl: ReportsFetch = (input, init) => {
    if (input.startsWith("/api/reports/summary")) {
      if (input.includes("from=2026-05-01")) {
        monthSignal = init?.signal;
        return monthResponse.promise;
      }
      if (input.includes("from=2026-01-01")) {
        yearSignal = init?.signal;
        return yearResponse.promise;
      }
    }
    if (input.startsWith("/api/payment-submissions")) {
      return Promise.resolve(jsonResponse({ data: [], total: 3, page: 1, pageSize: 1 }));
    }
    return Promise.reject(new Error(`Unexpected request: ${input}`));
  };

  return {
    fetchImpl,
    monthResponse,
    yearResponse,
    getMonthSignal: () => monthSignal,
    getYearSignal: () => yearSignal,
  };
}

describe("Reports request stale-response protection", () => {
  it("keeps This year results when This month resolves last", async () => {
    const race = createSummaryRaceFetch();
    const harness = createRequesterHarness(race.fetchImpl);

    const monthLoad = harness.start(queryFor("2026-05-01", "2026-05-15"));
    assert.equal(race.getMonthSignal()?.aborted, false);

    const yearLoad = harness.start(queryFor("2026-01-01", "2026-05-15"));
    assert.equal(race.getMonthSignal()?.aborted, true);
    assert.equal(race.getYearSignal()?.aborted, false);

    const yearSummary = summaryFor("2026-01-01T00:00:00.000Z", "2026-05-15T23:59:59.999Z");
    race.yearResponse.resolve(jsonResponse(yearSummary));
    await yearLoad;

    assert.deepEqual(harness.getState().summary, yearSummary);
    assert.equal(harness.getState().loading, false);
    assert.equal(harness.getState().error, null);
    assert.equal(harness.getState().pendingCount, 3);
    const latestSummary = harness.getState().summary;

    const snapshotsAfterYear = harness.snapshots.length;
    const monthSummary = summaryFor("2026-05-01T00:00:00.000Z", "2026-05-15T23:59:59.999Z");
    race.monthResponse.resolve(jsonResponse(monthSummary));
    await monthLoad;

    assert.equal(harness.getState().summary, latestSummary);
    assert.equal(harness.getState().loading, false);
    assert.equal(harness.getState().error, null);
    assert.equal(harness.snapshots.length, snapshotsAfterYear);
  });

  it("ignores an obsolete failure that resolves after the latest success", async () => {
    const race = createSummaryRaceFetch();
    const harness = createRequesterHarness(race.fetchImpl);

    const monthLoad = harness.start(queryFor("2026-05-01", "2026-05-15"));
    const yearLoad = harness.start(queryFor("2026-01-01", "2026-05-15"));

    const yearSummary = summaryFor("2026-01-01T00:00:00.000Z", "2026-05-15T23:59:59.999Z");
    race.yearResponse.resolve(jsonResponse(yearSummary));
    await yearLoad;
    assert.deepEqual(harness.getState().summary, yearSummary);
    const latestSummary = harness.getState().summary;
    const snapshotsAfterYear = harness.snapshots.length;

    race.monthResponse.resolve(jsonResponse({ error: { message: "Stale month failure" } }, 503));
    await monthLoad;

    assert.equal(harness.getState().summary, latestSummary);
    assert.equal(harness.getState().loading, false);
    assert.equal(harness.getState().error, null);
    assert.equal(harness.snapshots.length, snapshotsAfterYear);
  });

  it("does not let an old request clear loading while the latest is pending", async () => {
    const race = createSummaryRaceFetch();
    const harness = createRequesterHarness(race.fetchImpl);

    const monthLoad = harness.start(queryFor("2026-05-01", "2026-05-15"));
    const yearLoad = harness.start(queryFor("2026-01-01", "2026-05-15"));

    race.monthResponse.resolve(
      jsonResponse(summaryFor("2026-05-01T00:00:00.000Z", "2026-05-15T23:59:59.999Z")),
    );
    await monthLoad;

    assert.equal(harness.getState().loading, true);
    assert.equal(harness.getState().summary, null);
    assert.equal(harness.getState().error, null);
    assert.equal(harness.snapshots.length, 2);

    const yearSummary = summaryFor("2026-01-01T00:00:00.000Z", "2026-05-15T23:59:59.999Z");
    race.yearResponse.resolve(jsonResponse(yearSummary));
    await yearLoad;

    assert.deepEqual(harness.getState().summary, yearSummary);
    assert.equal(harness.getState().loading, false);
    assert.equal(harness.getState().error, null);
  });

  it("aborts in-flight requests on cancel and ignores the aborted settlement", async () => {
    let capturedSignal: AbortSignal | null | undefined;
    const abortableFetch: ReportsFetch = (_input, init) => {
      capturedSignal = init?.signal;
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          const error = new Error("Aborted");
          error.name = "AbortError";
          reject(error);
        });
      });
    };

    const harness = createRequesterHarness(abortableFetch);
    const loadPromise = harness.start(queryFor("2026-05-01", "2026-05-15"));
    assert.equal(capturedSignal?.aborted, false);

    harness.requester.cancel();
    assert.equal(capturedSignal?.aborted, true);
    await loadPromise;

    assert.equal(harness.getState().loading, true);
    assert.equal(harness.getState().summary, null);
    assert.equal(harness.getState().error, null);
    assert.equal(harness.snapshots.length, 1);
  });

  it("surfaces ordinary server and network failures for the latest request", async () => {
    const errorMessage = "Summary is temporarily unavailable.";
    const serverFailureFetch: ReportsFetch = (input) => {
      if (input.startsWith("/api/reports/summary")) {
        return Promise.resolve(jsonResponse({ error: { message: errorMessage } }, 503));
      }
      if (input.startsWith("/api/payment-submissions")) {
        return Promise.resolve(jsonResponse({ data: [], total: 0, page: 1, pageSize: 1 }));
      }
      return Promise.reject(new Error(`Unexpected request: ${input}`));
    };

    const serverHarness = createRequesterHarness(serverFailureFetch);
    await serverHarness.start(queryFor("", ""));
    assert.equal(serverHarness.getState().loading, false);
    assert.equal(serverHarness.getState().summary, null);
    assert.equal(serverHarness.getState().error, errorMessage);

    const networkHarness = createRequesterHarness(() => Promise.reject(new Error("offline")));
    await networkHarness.start(queryFor("", ""));
    assert.equal(networkHarness.getState().loading, false);
    assert.equal(networkHarness.getState().summary, null);
    assert.equal(
      networkHarness.getState().error,
      "We couldn't reach the server. Check your connection and try again.",
    );
  });
});
