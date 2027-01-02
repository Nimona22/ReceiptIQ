import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mapDatabaseQueryError, mapWorkflowRpcError } from "../src/lib/payments/errors";
import { createSlidingWindowRateLimiter, extractClientIp } from "../src/lib/payments/rate-limit";
import {
  buildEvidenceObjectPath,
  calculateTransactionsSummary,
  createEvidenceUploadUrlForPublicRequest,
  createPaymentRequestForMerchant,
  getEvidenceViewUrlForMerchant,
  getPaymentRequestDetailForMerchant,
  getPublicPaymentRequest,
  getReportsSummaryForMerchant,
  listPaymentRequestsForMerchant,
  listPaymentSubmissionsForMerchant,
  listTransactionsForMerchant,
  resolveOwnedMerchant,
  reviewPaymentSubmissionForMerchant,
  submitPublicPaymentReference,
  type EvidenceStorageClient,
  type PaymentsClient,
  type SummaryTransactionInput,
} from "../src/lib/payments/service";
import {
  createEvidenceUploadUrlSchema,
  createPaymentRequestSchema,
  idempotencyKeySchema,
  listPaymentRequestsQuerySchema,
  listPaymentSubmissionsQuerySchema,
  listTransactionsQuerySchema,
  MAX_EVIDENCE_FILE_SIZE_BYTES,
  PAYMENT_EVIDENCE_BUCKET,
  publicCodeSchema,
  reportsSummaryQuerySchema,
  reviewSubmissionSchema,
  SIGNED_EVIDENCE_VIEW_EXPIRES_SECONDS,
  submitPaymentReferenceSchema,
} from "../src/lib/payments/validation";

type QueryResult = {
  data: unknown;
  error: { code?: string; message?: string } | null;
  count?: number | null;
};

type RecordedOp = {
  kind: "from" | "rpc";
  target: string;
  action?: "select" | "insert";
  columns?: string;
  options?: unknown;
  payload?: unknown;
  filters: Array<[string, string, unknown]>;
  orders: Array<[string, boolean]>;
  range?: [number, number];
};

function createFakePaymentsClient(handler: (op: RecordedOp) => QueryResult) {
  const ops: RecordedOp[] = [];

  const client = {
    from(table: string) {
      const op: RecordedOp = { kind: "from", target: table, filters: [], orders: [] };
      ops.push(op);

      const execute = async () => handler(op);

      const builder = {
        select(columns: string, options?: unknown) {
          op.columns = columns;
          op.options = options;
          if (!op.action) op.action = "select";
          return builder;
        },
        insert(payload: unknown) {
          op.action = "insert";
          op.payload = payload;
          return builder;
        },
        eq(column: string, value: unknown) {
          op.filters.push(["eq", column, value]);
          return builder;
        },
        ilike(column: string, value: unknown) {
          op.filters.push(["ilike", column, value]);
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
        order(column: string, options?: { ascending?: boolean }) {
          op.orders.push([column, options?.ascending ?? true]);
          return builder;
        },
        range(from: number, to: number) {
          op.range = [from, to];
          return builder;
        },
        single: execute,
        maybeSingle: execute,
        then<TResult1 = QueryResult, TResult2 = never>(
          onfulfilled?: ((value: QueryResult) => TResult1 | PromiseLike<TResult1>) | null,
          onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
        ) {
          return execute().then(onfulfilled, onrejected);
        },
      };

      return builder;
    },
    async rpc(fnName: string, args: unknown) {
      const op: RecordedOp = {
        kind: "rpc",
        target: fnName,
        payload: args,
        filters: [],
        orders: [],
      };
      ops.push(op);
      return handler(op);
    },
  } as unknown as PaymentsClient;

  return { client, ops };
}

const IDENTITY_A = { userId: "11111111-1111-4111-8111-111111111111" };
const IDENTITY_B = { userId: "22222222-2222-4222-8222-222222222222" };
const MERCHANT_A_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const REQUEST_ID = "33333333-3333-4333-8333-333333333333";
const SUBMISSION_ID = "44444444-4444-4444-8444-444444444444";

const merchantARow = {
  id: MERCHANT_A_ID,
  owner_user_id: IDENTITY_A.userId,
  display_name: "Campus Coffee",
  business_type: "Cafe",
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-01T00:00:00.000Z",
};

const requestRow = {
  id: REQUEST_ID,
  merchant_id: MERCHANT_A_ID,
  public_code: "abcdef1234567890abcdef1234567890",
  description: "Espresso order",
  amount_minor: 12500,
  currency: "ETB",
  status: "created",
  expires_at: "2027-01-01T00:00:00.000Z",
  created_by: IDENTITY_A.userId,
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-01T00:00:00.000Z",
};

const submissionRow = {
  id: SUBMISSION_ID,
  payment_request_id: REQUEST_ID,
  customer_user_id: null,
  provider_name: "telebirr",
  transaction_reference: "tx-001",
  evidence_object_path: null,
  submitted_amount_minor: 12500,
  currency: "ETB",
  status: "pending_review",
  review_reason: null,
  reviewed_by: null,
  reviewed_at: null,
  created_at: "2026-01-01T01:00:00.000Z",
  updated_at: "2026-01-01T01:00:00.000Z",
};

describe("payments validation schemas", () => {
  it("validates create payment request bodies strictly", () => {
    const valid = createPaymentRequestSchema.safeParse({
      description: "  Bookshop invoice  ",
      amountMinor: 25000,
      currency: " etb ",
      expiresAt: "2027-02-01T12:00:00.000Z",
    });
    assert.equal(valid.success, true);
    if (valid.success) {
      assert.equal(valid.data.description, "Bookshop invoice");
      assert.equal(valid.data.currency, "ETB");
      assert.equal(valid.data.amountMinor, 25000);
    }

    const defaults = createPaymentRequestSchema.safeParse({
      description: "Tea",
      amountMinor: 5000,
    });
    assert.equal(defaults.success, true);
    if (defaults.success) {
      assert.equal(defaults.data.currency, "ETB");
      assert.equal(defaults.data.expiresAt, null);
    }

    assert.equal(
      createPaymentRequestSchema.safeParse({ description: "Tea", amountMinor: 12.5 }).success,
      false,
    );
    assert.equal(
      createPaymentRequestSchema.safeParse({ description: "Tea", amountMinor: 0 }).success,
      false,
    );
    assert.equal(
      createPaymentRequestSchema.safeParse({ description: "Tea", amountMinor: -100 }).success,
      false,
    );
    assert.equal(
      createPaymentRequestSchema.safeParse({ description: "Tea", amountMinor: "5000" }).success,
      false,
    );
    assert.equal(
      createPaymentRequestSchema.safeParse({
        description: "Tea",
        amountMinor: 5000,
        currency: "ET",
      }).success,
      false,
    );
    assert.equal(
      createPaymentRequestSchema.safeParse({
        description: "Tea",
        amountMinor: 5000,
        currency: "123",
      }).success,
      false,
    );
    assert.equal(
      createPaymentRequestSchema.safeParse({
        description: "Tea",
        amountMinor: 5000,
        merchant_id: MERCHANT_A_ID,
      }).success,
      false,
    );
    assert.equal(
      createPaymentRequestSchema.safeParse({
        description: "Tea",
        amountMinor: 5000,
        status: "verified",
      }).success,
      false,
    );
  });

  it("validates public payment submissions and blocks path traversal and status injection", () => {
    const valid = submitPaymentReferenceSchema.safeParse({
      providerName: "Telebirr",
      transactionReference: "REF-12345",
      submittedAmountMinor: 12500,
      currency: "etb",
      evidenceObjectPath: null,
    });
    assert.equal(valid.success, true);
    if (valid.success) {
      assert.equal(valid.data.currency, "ETB");
      assert.equal(valid.data.evidenceObjectPath, null);
    }

    assert.equal(
      submitPaymentReferenceSchema.safeParse({
        transactionReference: "REF-12345",
        submittedAmountMinor: 12500,
      }).success,
      false,
    );
    assert.equal(
      submitPaymentReferenceSchema.safeParse({
        providerName: "Telebirr",
        transactionReference: "REF-12345",
        submittedAmountMinor: 12500,
        evidenceObjectPath: "../secret.png",
      }).success,
      false,
    );
    assert.equal(
      submitPaymentReferenceSchema.safeParse({
        providerName: "Telebirr",
        transactionReference: "REF-12345",
        submittedAmountMinor: 12500,
        evidenceObjectPath: "/leading/slash.png",
      }).success,
      false,
    );
    assert.equal(
      submitPaymentReferenceSchema.safeParse({
        providerName: "Telebirr",
        transactionReference: "REF-12345",
        submittedAmountMinor: 12500,
        status: "verified",
      }).success,
      false,
    );
    assert.equal(publicCodeSchema.safeParse("abc_123-XYZ").success, true);
    assert.equal(publicCodeSchema.safeParse("../bad").success, false);
  });

  it("validates review decisions: blocks 'verified' and requires non-empty rejection reason", () => {
    assert.equal(
      reviewSubmissionSchema.safeParse({ decision: "manually_confirmed" }).success,
      true,
    );
    assert.equal(
      reviewSubmissionSchema.safeParse({
        decision: "rejected",
        reason: "Reference not found in bank statement.",
      }).success,
      true,
    );

    const verifiedAttempt = reviewSubmissionSchema.safeParse({ decision: "verified" });
    assert.equal(verifiedAttempt.success, false);
    if (!verifiedAttempt.success) {
      assert.match(verifiedAttempt.error.issues[0]?.message ?? "", /verified/i);
    }

    assert.equal(reviewSubmissionSchema.safeParse({ decision: "rejected" }).success, false);
    assert.equal(
      reviewSubmissionSchema.safeParse({ decision: "rejected", reason: "   " }).success,
      false,
    );
    assert.equal(
      reviewSubmissionSchema.safeParse({
        decision: "manually_confirmed",
        reviewed_by: IDENTITY_B.userId,
      }).success,
      false,
    );
  });

  it("validates pagination and filter query parameters strictly", () => {
    const reqQuery = listPaymentRequestsQuerySchema.safeParse({
      page: "2",
      pageSize: "50",
      status: "pending_review",
    });
    assert.equal(reqQuery.success, true);
    if (reqQuery.success) {
      assert.equal(reqQuery.data.page, 2);
      assert.equal(reqQuery.data.pageSize, 50);
    }

    assert.equal(listPaymentRequestsQuerySchema.safeParse({ page: "0" }).success, false);
    assert.equal(listPaymentRequestsQuerySchema.safeParse({ page: "1.5" }).success, false);
    assert.equal(listPaymentRequestsQuerySchema.safeParse({ pageSize: "101" }).success, false);

    assert.equal(
      listTransactionsQuerySchema.safeParse({
        from: "2026-02-01T00:00:00Z",
        to: "2026-01-01T00:00:00Z",
      }).success,
      false,
    );
    assert.equal(
      reportsSummaryQuerySchema.safeParse({
        currency: "usd",
        from: "2026-01-01T00:00:00Z",
        to: "2026-02-01T00:00:00Z",
      }).success,
      true,
    );

    const subQuery = listPaymentSubmissionsQuerySchema.safeParse({
      page: "1",
      pageSize: "25",
      status: "pending_review",
    });
    assert.equal(subQuery.success, true);
    if (subQuery.success) {
      assert.equal(subQuery.data.status, "pending_review");
      assert.equal(subQuery.data.pageSize, 25);
    }
    assert.equal(
      listPaymentSubmissionsQuerySchema.safeParse({ status: "invalid_status" }).success,
      false,
    );
  });
});

describe("deterministic minor-unit summary arithmetic", () => {
  it("computes exact integer totals grouped by currency and source", () => {
    const rows: SummaryTransactionInput[] = [
      { transaction_type: "income", source: "manual", amount_minor: 10010, currency: "ETB" },
      { transaction_type: "income", source: "manual", amount_minor: 20020, currency: "ETB  " },
      {
        transaction_type: "income",
        source: "payment_provider",
        amount_minor: 5000,
        currency: "ETB",
      },
      { transaction_type: "income", source: "receipt", amount_minor: 1000, currency: "ETB" },
      { transaction_type: "expense", source: "receipt", amount_minor: 3030, currency: "ETB" },
      {
        transaction_type: "income",
        source: "payment_provider",
        amount_minor: 250,
        currency: "USD",
      },
    ];

    const result = calculateTransactionsSummary(rows);
    assert.equal(result.ok, true);
    if (!result.ok) return;

    assert.equal(result.data.totalTransactions, 6);
    assert.deepEqual(result.data.byCurrency, [
      {
        currency: "ETB",
        incomeMinor: 36030,
        expenseMinor: 3030,
        netMinor: 33000,
        manualIncomeMinor: 30030,
        providerIncomeMinor: 5000,
        receiptIncomeMinor: 1000,
        transactionCount: 5,
        incomeCount: 4,
        expenseCount: 1,
      },
      {
        currency: "USD",
        incomeMinor: 250,
        expenseMinor: 0,
        netMinor: 250,
        manualIncomeMinor: 0,
        providerIncomeMinor: 250,
        receiptIncomeMinor: 0,
        transactionCount: 1,
        incomeCount: 1,
        expenseCount: 0,
      },
    ]);
  });

  it("handles empty rows and string-encoded bigint integers", () => {
    const empty = calculateTransactionsSummary([]);
    assert.equal(empty.ok, true);
    if (empty.ok) {
      assert.deepEqual(empty.data, { byCurrency: [], totalTransactions: 0 });
    }

    const stringBigint = calculateTransactionsSummary([
      {
        transaction_type: "income",
        source: "manual",
        amount_minor: "9007199254740990" as unknown as number,
        currency: "ETB",
      },
      {
        transaction_type: "income",
        source: "manual",
        amount_minor: "1" as unknown as number,
        currency: "ETB",
      },
    ]);
    assert.equal(stringBigint.ok, true);
    if (stringBigint.ok) {
      assert.equal(stringBigint.data.byCurrency[0]?.incomeMinor, 9007199254740991);
    }
  });

  it("fails safely on invalid amounts or safe-integer overflow", () => {
    const floatRow = calculateTransactionsSummary([
      { transaction_type: "income", source: "manual", amount_minor: 12.34, currency: "ETB" },
    ]);
    assert.equal(floatRow.ok, false);
    if (!floatRow.ok) assert.equal(floatRow.error.status, 500);

    const overflow = calculateTransactionsSummary([
      {
        transaction_type: "income",
        source: "manual",
        amount_minor: Number.MAX_SAFE_INTEGER,
        currency: "ETB",
      },
      {
        transaction_type: "income",
        source: "manual",
        amount_minor: 1,
        currency: "ETB",
      },
    ]);
    assert.equal(overflow.ok, false);
    if (!overflow.ok) assert.equal(overflow.error.status, 500);
  });
});

describe("merchant ownership guard and payment services", () => {
  it("resolves merchant by verified owner id and denies missing or mismatched owners", async () => {
    const missing = createFakePaymentsClient(() => ({ data: null, error: null }));
    const missingRes = await resolveOwnedMerchant(missing.client, IDENTITY_A);
    assert.equal(missingRes.ok, false);
    if (!missingRes.ok) assert.equal(missingRes.error.status, 403);
    assert.deepEqual(missing.ops[0]?.filters, [["eq", "owner_user_id", IDENTITY_A.userId]]);

    const mismatched = createFakePaymentsClient(() => ({
      data: { ...merchantARow, owner_user_id: IDENTITY_B.userId },
      error: null,
    }));
    const mismatchedRes = await resolveOwnedMerchant(mismatched.client, IDENTITY_A);
    assert.equal(mismatchedRes.ok, false);
    if (!mismatchedRes.ok) assert.equal(mismatchedRes.error.status, 403);
  });

  it("creates payment requests with only granted insert columns and server-derived merchant/creator", async () => {
    const { client, ops } = createFakePaymentsClient((op) => {
      if (op.target === "merchants") return { data: merchantARow, error: null };
      return { data: requestRow, error: null };
    });

    const result = await createPaymentRequestForMerchant(
      client,
      IDENTITY_A,
      {
        description: "Espresso order",
        amountMinor: 12500,
        currency: "etb",
        expiresAt: "2027-01-01T00:00:00.000Z",
      },
      Date.parse("2026-06-01T00:00:00.000Z"),
    );

    assert.equal(result.ok, true);
    const insertOp = ops.find((op) => op.target === "payment_requests");
    assert.equal(insertOp?.action, "insert");
    assert.deepEqual(insertOp?.payload, {
      merchant_id: MERCHANT_A_ID,
      description: "Espresso order",
      amount_minor: 12500,
      currency: "ETB",
      expires_at: "2027-01-01T00:00:00.000Z",
      created_by: IDENTITY_A.userId,
    });
    const payload = insertOp?.payload as Record<string, unknown>;
    assert.equal("id" in payload, false);
    assert.equal("public_code" in payload, false);
    assert.equal("status" in payload, false);
  });

  it("rejects past expiresAt before writing to the database", async () => {
    const { client, ops } = createFakePaymentsClient(() => ({ data: merchantARow, error: null }));
    const result = await createPaymentRequestForMerchant(
      client,
      IDENTITY_A,
      {
        description: "Espresso order",
        amountMinor: 12500,
        expiresAt: "2026-01-01T00:00:00.000Z",
      },
      Date.parse("2026-06-01T00:00:00.000Z"),
    );
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.error.status, 400);
    assert.equal(ops.length, 0);
  });

  it("lists paginated payment requests scoped by owned merchant id", async () => {
    const { client, ops } = createFakePaymentsClient((op) => {
      if (op.target === "merchants") return { data: merchantARow, error: null };
      return { data: [requestRow], error: null, count: 25 };
    });

    const result = await listPaymentRequestsForMerchant(client, IDENTITY_A, {
      page: "2",
      pageSize: "10",
      status: "created",
    });

    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.data.page, 2);
      assert.equal(result.data.pageSize, 10);
      assert.equal(result.data.total, 25);
      assert.equal(result.data.totalPages, 3);
      assert.equal(result.data.items.length, 1);
    }

    const listOp = ops.find((op) => op.target === "payment_requests");
    assert.deepEqual(listOp?.filters, [
      ["eq", "merchant_id", MERCHANT_A_ID],
      ["eq", "status", "created"],
    ]);
    assert.deepEqual(listOp?.range, [10, 19]);
  });

  it("returns 404 when requesting another merchant's payment request detail", async () => {
    const { client, ops } = createFakePaymentsClient((op) => {
      if (op.target === "merchants") return { data: merchantARow, error: null };
      return { data: null, error: null };
    });

    const result = await getPaymentRequestDetailForMerchant(client, IDENTITY_A, REQUEST_ID);
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.error.status, 404);
    assert.equal(
      ops.some((op) => op.target === "payment_submissions"),
      false,
    );

    const detailOp = ops.find((op) => op.target === "payment_requests");
    assert.deepEqual(detailOp?.filters, [
      ["eq", "id", REQUEST_ID],
      ["eq", "merchant_id", MERCHANT_A_ID],
    ]);
  });

  it("returns own request detail with its submissions", async () => {
    const { client } = createFakePaymentsClient((op) => {
      if (op.target === "merchants") return { data: merchantARow, error: null };
      if (op.target === "payment_requests") return { data: requestRow, error: null };
      return { data: [submissionRow], error: null };
    });

    const result = await getPaymentRequestDetailForMerchant(client, IDENTITY_A, REQUEST_ID);
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.data.request.id, REQUEST_ID);
      assert.equal(result.data.submissions.length, 1);
      assert.equal(result.data.submissions[0]?.id, SUBMISSION_ID);
    }
  });

  it("lists paginated payment submissions enriched with parent request scoped by merchant id", async () => {
    const { client, ops } = createFakePaymentsClient((op) => {
      if (op.target === "merchants") return { data: merchantARow, error: null };
      return {
        data: [
          {
            ...submissionRow,
            payment_requests: {
              id: REQUEST_ID,
              public_code: requestRow.public_code,
              description: requestRow.description,
              amount_minor: requestRow.amount_minor,
              currency: "ETB  ",
              status: "pending_review",
              merchant_id: MERCHANT_A_ID,
            },
          },
        ],
        error: null,
        count: 1,
      };
    });

    const result = await listPaymentSubmissionsForMerchant(client, IDENTITY_A, {
      status: "pending_review",
      page: "1",
      pageSize: "20",
    });

    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.data.total, 1);
      assert.equal(result.data.items.length, 1);
      assert.equal(result.data.items[0]?.id, SUBMISSION_ID);
      assert.equal(result.data.items[0]?.paymentRequest.publicCode, requestRow.public_code);
      assert.equal(result.data.items[0]?.paymentRequest.currency, "ETB");
      assert.equal(result.data.items[0]?.paymentRequest.amountMinor, 12500);
    }

    const listOp = ops.find((op) => op.target === "payment_submissions");
    assert.deepEqual(listOp?.filters, [
      ["eq", "payment_requests.merchant_id", MERCHANT_A_ID],
      ["eq", "status", "pending_review"],
    ]);
    assert.deepEqual(listOp?.range, [0, 19]);
  });

  it("rejects mismatched merchant rows in joined payment submissions query", async () => {
    const { client } = createFakePaymentsClient((op) => {
      if (op.target === "merchants") return { data: merchantARow, error: null };
      return {
        data: [
          {
            ...submissionRow,
            payment_requests: {
              id: REQUEST_ID,
              public_code: requestRow.public_code,
              description: requestRow.description,
              amount_minor: requestRow.amount_minor,
              currency: "ETB",
              status: "pending_review",
              merchant_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
            },
          },
        ],
        error: null,
        count: 1,
      };
    });

    const result = await listPaymentSubmissionsForMerchant(client, IDENTITY_A, {});
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.error.status, 500);
  });

  it("calls review_payment_submission RPC and blocks 'verified' decision", async () => {
    const { client, ops } = createFakePaymentsClient((op) => {
      if (op.target === "merchants") return { data: merchantARow, error: null };
      return {
        data: [
          {
            submission_id: SUBMISSION_ID,
            status: "manually_confirmed",
            request_status: "manually_confirmed",
            transaction_id: "55555555-5555-4555-8555-555555555555",
            message: "Submission manually confirmed.",
          },
        ],
        error: null,
      };
    });

    const blocked = await reviewPaymentSubmissionForMerchant(client, IDENTITY_A, SUBMISSION_ID, {
      decision: "verified",
    });
    assert.equal(blocked.ok, false);
    if (!blocked.ok) assert.equal(blocked.error.status, 400);
    assert.equal(ops.length, 0);

    const allowed = await reviewPaymentSubmissionForMerchant(client, IDENTITY_A, SUBMISSION_ID, {
      decision: "manually_confirmed",
      reason: "Matched bank app entry.",
    });
    assert.equal(allowed.ok, true);
    if (allowed.ok) {
      assert.equal(allowed.data.status, "manually_confirmed");
      assert.equal(allowed.data.requestStatus, "manually_confirmed");
    }
    const rpcOp = ops.find((op) => op.kind === "rpc");
    assert.equal(rpcOp?.target, "review_payment_submission");
    assert.deepEqual(rpcOp?.payload, {
      p_submission_id: SUBMISSION_ID,
      p_decision: "manually_confirmed",
      p_reason: "Matched bank app entry.",
    });
  });

  it("escapes LIKE wildcards when searching transactions", async () => {
    const { client, ops } = createFakePaymentsClient((op) => {
      if (op.target === "merchants") return { data: merchantARow, error: null };
      return { data: [], error: null, count: 0 };
    });

    const result = await listTransactionsForMerchant(client, IDENTITY_A, {
      q: "50%_off\\deal",
      type: "income",
      source: "manual",
      currency: "etb",
    });
    assert.equal(result.ok, true);

    const txOp = ops.find((op) => op.target === "transactions");
    assert.deepEqual(txOp?.filters, [
      ["eq", "merchant_id", MERCHANT_A_ID],
      ["eq", "transaction_type", "income"],
      ["eq", "source", "manual"],
      ["eq", "currency", "ETB"],
      ["ilike", "description", "%50\\%\\_off\\\\deal%"],
    ]);
  });

  it("batches transaction summary reads past 1000 rows without silent truncation", async () => {
    let callCount = 0;
    const { client } = createFakePaymentsClient((op) => {
      if (op.target === "merchants") return { data: merchantARow, error: null };
      callCount += 1;
      if (callCount === 1) {
        return {
          data: Array.from({ length: 1000 }, () => ({
            transaction_type: "income",
            source: "manual",
            amount_minor: 100,
            currency: "ETB",
          })),
          error: null,
        };
      }
      return {
        data: [
          {
            transaction_type: "expense",
            source: "receipt",
            amount_minor: 500,
            currency: "ETB",
          },
        ],
        error: null,
      };
    });

    const result = await getReportsSummaryForMerchant(client, IDENTITY_A, {});
    assert.equal(result.ok, true);
    assert.equal(callCount, 2);
    if (result.ok) {
      assert.equal(result.data.totalTransactions, 1001);
      assert.equal(result.data.byCurrency[0]?.incomeMinor, 100000);
      assert.equal(result.data.byCurrency[0]?.expenseMinor, 500);
      assert.equal(result.data.byCurrency[0]?.netMinor, 99500);
    }
  });
});

describe("public lookup, submission RPC, and error mapping", () => {
  it("looks up a public payment request via RPC and returns 404 when absent", async () => {
    const found = createFakePaymentsClient(() => ({
      data: [
        {
          public_code: "abcdef1234567890",
          description: "Coffee",
          amount_minor: 8000,
          currency: "ETB  ",
          status: "created",
          expires_at: null,
          merchant_display_name: "Campus Coffee",
        },
      ],
      error: null,
    }));

    const res = await getPublicPaymentRequest(found.client, "abcdef1234567890");
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.data.currency, "ETB");
      assert.equal(res.data.merchantDisplayName, "Campus Coffee");
    }

    const empty = createFakePaymentsClient(() => ({ data: [], error: null }));
    const notFound = await getPublicPaymentRequest(empty.client, "missing-code");
    assert.equal(notFound.ok, false);
    if (!notFound.ok) assert.equal(notFound.error.status, 404);
  });

  it("maps duplicate-reference SQL error 23505 to 409 Conflict on public submission", async () => {
    const dup = createFakePaymentsClient(() => ({
      data: null,
      error: { code: "23505", message: "that transaction reference has already been submitted" },
    }));

    const res = await submitPublicPaymentReference(dup.client, "abcdef1234567890", {
      providerName: "Telebirr",
      transactionReference: "REF-DUP-1",
      submittedAmountMinor: 8000,
      currency: "ETB",
      evidenceObjectPath: null,
    });
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.error.status, 409);
      assert.equal(res.error.code, "CONFLICT");
      assert.match(res.error.message, /already been submitted/i);
    }
  });

  it("maps all workflow and database error codes without leaking raw secrets", () => {
    assert.equal(mapWorkflowRpcError({ code: "23505" }, "submission").status, 409);
    assert.equal(
      mapWorkflowRpcError(
        {
          code: "55000",
          message: "invalid state transition: submission has already been reviewed",
        },
        "review",
      ).status,
      409,
    );
    assert.equal(mapWorkflowRpcError({ code: "P0002" }, "review").status, 404);
    assert.equal(
      mapWorkflowRpcError({ code: "22023", message: "payment request has expired" }, "submission")
        .status,
      400,
    );
    assert.equal(mapWorkflowRpcError({ code: "28000" }, "review").status, 401);
    assert.equal(mapWorkflowRpcError({ code: "42501" }, "review").status, 403);

    const unknown = mapWorkflowRpcError(
      { code: "XX000", message: "postgres://super-secret-password@host" },
      "submission",
    );
    assert.equal(unknown.status, 500);
    assert.doesNotMatch(unknown.message, /secret/i);

    assert.equal(mapDatabaseQueryError({ code: "42501" }, "fallback").status, 403);
    assert.equal(mapDatabaseQueryError({ code: "22P02" }, "fallback").status, 400);
    assert.equal(
      mapDatabaseQueryError({ code: "XX999", message: "stack trace" }, "Safe fallback").message,
      "Safe fallback",
    );
  });
});

describe("sliding-window rate limiter", () => {
  it("enforces request caps per key and releases slots as the window slides", () => {
    let nowMs = 10_000;
    const limiter = createSlidingWindowRateLimiter({
      maxRequests: 2,
      windowMs: 10_000,
      now: () => nowMs,
    });

    const first = limiter.check("submit:1.2.3.4");
    assert.equal(first.allowed, true);
    assert.equal(first.remaining, 1);

    nowMs = 13_000;
    const second = limiter.check("submit:1.2.3.4");
    assert.equal(second.allowed, true);
    assert.equal(second.remaining, 0);

    // Different IP has an independent bucket.
    assert.equal(limiter.check("submit:5.6.7.8").allowed, true);

    nowMs = 15_000;
    const blocked = limiter.check("submit:1.2.3.4");
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.retryAfterSeconds, 5);

    // First timestamp (10_000) expires at 20_000, opening one slot.
    nowMs = 20_001;
    const reopened = limiter.check("submit:1.2.3.4");
    assert.equal(reopened.allowed, true);
    assert.equal(reopened.remaining, 0);
  });

  it("evicts oldest keys when maxKeys is reached and extracts client IPs safely", () => {
    let nowMs = 1_000;
    const limiter = createSlidingWindowRateLimiter({
      maxRequests: 1,
      windowMs: 60_000,
      maxKeys: 2,
      now: () => nowMs,
    });

    assert.equal(limiter.check("k1").allowed, true);
    nowMs += 100;
    assert.equal(limiter.check("k2").allowed, true);
    nowMs += 100;
    assert.equal(limiter.check("k3").allowed, true);
    // k1 was evicted, so it can pass again.
    assert.equal(limiter.check("k1").allowed, true);

    assert.equal(
      extractClientIp(new Headers({ "x-forwarded-for": "203.0.113.7, 10.0.0.1" })),
      "203.0.113.7",
    );
    assert.equal(extractClientIp(new Headers({ "x-real-ip": "198.51.100.2" })), "198.51.100.2");
    assert.equal(extractClientIp(new Headers()), "unknown");
  });
});

type StorageCall =
  | { kind: "upload"; bucket: string; path: string; options?: { upsert: boolean } }
  | { kind: "view"; bucket: string; path: string; expiresIn: number };

function createFakeStorageClient(
  handlers: {
    onUpload?: (
      path: string,
      options?: { upsert: boolean },
    ) => {
      data: { signedUrl: string; token: string; path: string } | null;
      error: { message?: string } | null;
    };
    onView?: (
      path: string,
      expiresIn: number,
    ) => {
      data: { signedUrl: string } | null;
      error: { message?: string } | null;
    };
  } = {},
) {
  const calls: StorageCall[] = [];
  const client: EvidenceStorageClient = {
    storage: {
      from(bucket: string) {
        return {
          async createSignedUploadUrl(path: string, options?: { upsert: boolean }) {
            calls.push({ kind: "upload", bucket, path, options });
            if (handlers.onUpload) return handlers.onUpload(path, options);
            return {
              data: {
                signedUrl: `https://storage.test/upload/${path}?token=tok-123`,
                token: "tok-123",
                path,
              },
              error: null,
            };
          },
          async createSignedUrl(path: string, expiresIn: number) {
            calls.push({ kind: "view", bucket, path, expiresIn });
            if (handlers.onView) return handlers.onView(path, expiresIn);
            return {
              data: {
                signedUrl: `https://storage.test/view/${path}?expires=${expiresIn}`,
              },
              error: null,
            };
          },
        };
      },
    },
  };
  return { client, calls };
}

describe("evidence storage signed URLs and idempotency", () => {
  it("accepts same-request evidence and optional evidence without changing the submitted path", async () => {
    const { client, ops } = createFakePaymentsClient(() => ({
      data: [{ submission_id: SUBMISSION_ID, status: "pending_review", message: "Pending review" }],
      error: null,
    }));
    for (const evidenceObjectPath of [
      ...["jpg", "png", "webp", "pdf"].map(
        (ext) => `requests/Code_A-123/77777777-7777-4777-8777-777777777777.${ext}`,
      ),
      undefined,
      null,
      "",
      "   ",
    ]) {
      const result = await submitPublicPaymentReference(client, " Code_A-123 ", {
        providerName: "Fictional provider",
        transactionReference: "TEST-EVIDENCE",
        submittedAmountMinor: 12500,
        evidenceObjectPath,
      });
      assert.equal(result.ok, true);
      assert.equal(
        (ops.at(-1)?.payload as Record<string, unknown>).p_evidence_object_path,
        evidenceObjectPath?.trim() || null,
      );
    }
  });

  it("rejects cross-request and malformed evidence before calling the submission RPC", async () => {
    const { client, ops } = createFakePaymentsClient(() => ({
      data: [{ submission_id: SUBMISSION_ID, status: "pending_review", message: "Pending review" }],
      error: null,
    }));
    const file = "77777777-7777-4777-8777-777777777777.png";
    for (const evidenceObjectPath of [
      `requests/Code_B/${file}`,
      `requests/Code_A-extra/${file}`,
      `requests/code_a/${file}`,
      `requests/Code_A/nested/${file}`,
      `requests/Code_A/../${file}`,
      `requests/Code_A/%2e%2e/${file}`,
      `requests/Code_A/${file}?download=1`,
      `requests/Code_A/${file}.exe`,
      "requests/Code_A/not-generated.png",
      `receipts/Code_A/${file}`,
      `https://storage.test/requests/Code_A/${file}`,
    ]) {
      const result = await submitPublicPaymentReference(
        client,
        "Code_A",
        {
          providerName: "Fictional provider",
          transactionReference: "TEST-EVIDENCE",
          submittedAmountMinor: 12500,
          evidenceObjectPath,
        },
        "existing-retry-key",
      );
      assert.equal(result.ok, false, evidenceObjectPath);
      if (!result.ok) assert.equal(result.error.status, 400);
    }
    assert.equal(ops.length, 0, "Rejected evidence must never reach a mutating RPC");
  });

  it("never signs cross-request or invalid stored evidence, even for the owning merchant", async () => {
    const file = "77777777-7777-4777-8777-777777777777.png";
    for (const evidencePath of [
      `requests/Code_B/${file}`,
      `requests/Code_A-extra/${file}`,
      `requests/code_a/${file}`,
      `requests/Code_A/nested/${file}`,
      `requests/Code_A/../${file}`,
      `requests/Code_A/%2e%2e/${file}`,
      `requests/Code_A/${file}?download=1`,
      `requests/Code_A/${file}.exe`,
      "requests/Code_A/not-generated.png",
      `receipts/Code_A/${file}`,
      `https://storage.test/requests/Code_A/${file}`,
      ` requests/Code_A/${file}`,
      `requests/Code_A/${file}\n`,
    ]) {
      for (const publicCode of ["Code_A", undefined]) {
        const storage = createFakeStorageClient();
        const { client } = createFakePaymentsClient((op) => ({
          data:
            op.target === "merchants"
              ? merchantARow
              : {
                  id: SUBMISSION_ID,
                  evidence_object_path: evidencePath,
                  payment_requests: { merchant_id: MERCHANT_A_ID, public_code: publicCode },
                },
          error: null,
        }));
        const result = await getEvidenceViewUrlForMerchant(
          client,
          storage.client,
          IDENTITY_A,
          SUBMISSION_ID,
        );
        assert.equal(result.ok, false, evidencePath);
        assert.equal(storage.calls.length, 0, "Invalid stored evidence must never be signed");
      }
    }
  });

  it("never signs valid-looking evidence when the associated request code is unavailable", async () => {
    for (const publicCode of [undefined, null, ""]) {
      const storage = createFakeStorageClient();
      const { client } = createFakePaymentsClient((op) => ({
        data:
          op.target === "merchants"
            ? merchantARow
            : {
                id: SUBMISSION_ID,
                evidence_object_path: "requests/Code_A/77777777-7777-4777-8777-777777777777.png",
                payment_requests: { merchant_id: MERCHANT_A_ID, public_code: publicCode },
              },
        error: null,
      }));
      const result = await getEvidenceViewUrlForMerchant(
        client,
        storage.client,
        IDENTITY_A,
        SUBMISSION_ID,
      );
      assert.equal(result.ok, false);
      assert.equal(storage.calls.length, 0);
    }
  });

  it("validates evidence upload MIME types and file size limits strictly", () => {
    for (const contentType of ["image/jpeg", "image/png", "image/webp", "application/pdf"]) {
      const ok = createEvidenceUploadUrlSchema.safeParse({
        contentType,
        fileSizeBytes: MAX_EVIDENCE_FILE_SIZE_BYTES,
      });
      assert.equal(ok.success, true, `${contentType} at 5MB should pass`);
    }

    const normalized = createEvidenceUploadUrlSchema.safeParse({
      contentType: "  IMAGE/PNG  ",
      fileSizeBytes: 1024,
    });
    assert.equal(normalized.success, true);
    if (normalized.success) assert.equal(normalized.data.contentType, "image/png");

    for (const badType of ["image/svg+xml", "text/html", "application/octet-stream", "image/gif"]) {
      assert.equal(
        createEvidenceUploadUrlSchema.safeParse({ contentType: badType, fileSizeBytes: 1024 })
          .success,
        false,
        `${badType} must be rejected`,
      );
    }

    assert.equal(
      createEvidenceUploadUrlSchema.safeParse({
        contentType: "image/png",
        fileSizeBytes: MAX_EVIDENCE_FILE_SIZE_BYTES + 1,
      }).success,
      false,
    );
    assert.equal(
      createEvidenceUploadUrlSchema.safeParse({ contentType: "image/png", fileSizeBytes: 0 })
        .success,
      false,
    );
    assert.equal(
      createEvidenceUploadUrlSchema.safeParse({ contentType: "image/png", fileSizeBytes: -10 })
        .success,
      false,
    );
    assert.equal(
      createEvidenceUploadUrlSchema.safeParse({ contentType: "image/png", fileSizeBytes: 10.5 })
        .success,
      false,
    );
    assert.equal(
      createEvidenceUploadUrlSchema.safeParse({
        contentType: "image/png",
        fileSizeBytes: 1024,
        objectPath: "evil/override.png",
      }).success,
      false,
    );
  });

  it("validates Idempotency-Key values strictly", () => {
    const valid = idempotencyKeySchema.safeParse("  550e8400-e29b-41d4-a716-446655440000  ");
    assert.equal(valid.success, true);
    if (valid.success) assert.equal(valid.data, "550e8400-e29b-41d4-a716-446655440000");

    assert.equal(idempotencyKeySchema.safeParse("req_1:attempt.2").success, true);
    assert.equal(idempotencyKeySchema.safeParse("").success, false);
    assert.equal(idempotencyKeySchema.safeParse("   ").success, false);
    assert.equal(idempotencyKeySchema.safeParse("has spaces").success, false);
    assert.equal(idempotencyKeySchema.safeParse("a/b").success, false);
    assert.equal(idempotencyKeySchema.safeParse("x".repeat(129)).success, false);
  });

  it("builds server-generated evidence object paths scoped to publicCode", () => {
    const fixedId = "99999999-9999-4999-8999-999999999999";
    assert.equal(
      buildEvidenceObjectPath("pub_abc123", "image/jpeg", fixedId),
      `requests/pub_abc123/${fixedId}.jpg`,
    );
    assert.equal(
      buildEvidenceObjectPath("pub_abc123", "image/png", fixedId),
      `requests/pub_abc123/${fixedId}.png`,
    );
    assert.equal(
      buildEvidenceObjectPath("pub_abc123", "image/webp", fixedId),
      `requests/pub_abc123/${fixedId}.webp`,
    );
    assert.equal(
      buildEvidenceObjectPath("pub_abc123", "application/pdf", fixedId),
      `requests/pub_abc123/${fixedId}.pdf`,
    );
  });

  it("creates signed upload URL only for open public requests and uses private bucket without upsert", async () => {
    const fixedId = "88888888-8888-4888-8888-888888888888";
    const storage = createFakeStorageClient();
    const publicClient = createFakePaymentsClient(() => ({
      data: [
        {
          public_code: "abcdef1234567890",
          description: "Coffee",
          amount_minor: 8000,
          currency: "ETB",
          status: "created",
          expires_at: "2027-01-01T00:00:00.000Z",
          merchant_display_name: "Campus Coffee",
        },
      ],
      error: null,
    }));

    const ok = await createEvidenceUploadUrlForPublicRequest(
      publicClient.client,
      storage.client,
      "abcdef1234567890",
      { contentType: "image/jpeg", fileSizeBytes: 250_000 },
      { generateId: () => fixedId, nowMs: Date.parse("2026-06-01T00:00:00.000Z") },
    );

    assert.equal(ok.ok, true);
    if (ok.ok) {
      assert.equal(ok.data.bucket, PAYMENT_EVIDENCE_BUCKET);
      assert.equal(ok.data.objectPath, `requests/abcdef1234567890/${fixedId}.jpg`);
      assert.equal(ok.data.contentType, "image/jpeg");
      assert.equal(ok.data.maxFileSizeBytes, MAX_EVIDENCE_FILE_SIZE_BYTES);
      assert.ok(ok.data.signedUrl.includes(ok.data.objectPath));
      assert.equal(ok.data.token, "tok-123");
    }

    assert.deepEqual(storage.calls, [
      {
        kind: "upload",
        bucket: PAYMENT_EVIDENCE_BUCKET,
        path: `requests/abcdef1234567890/${fixedId}.jpg`,
        options: { upsert: false },
      },
    ]);

    // Closed/pending/expired/missing requests do not mint upload URLs.
    const expiredStorage = createFakeStorageClient();
    const expiredClient = createFakePaymentsClient(() => ({
      data: [
        {
          public_code: "abcdef1234567890",
          description: "Coffee",
          amount_minor: 8000,
          currency: "ETB",
          status: "expired",
          expires_at: "2020-01-01T00:00:00.000Z",
          merchant_display_name: "Campus Coffee",
        },
      ],
      error: null,
    }));
    const expiredRes = await createEvidenceUploadUrlForPublicRequest(
      expiredClient.client,
      expiredStorage.client,
      "abcdef1234567890",
      { contentType: "image/png", fileSizeBytes: 1000 },
    );
    assert.equal(expiredRes.ok, false);
    if (!expiredRes.ok) assert.equal(expiredRes.error.status, 400);
    assert.equal(expiredStorage.calls.length, 0);

    const pendingClient = createFakePaymentsClient(() => ({
      data: [
        {
          public_code: "abcdef1234567890",
          description: "Coffee",
          amount_minor: 8000,
          currency: "ETB",
          status: "pending_review",
          expires_at: null,
          merchant_display_name: "Campus Coffee",
        },
      ],
      error: null,
    }));
    const pendingRes = await createEvidenceUploadUrlForPublicRequest(
      pendingClient.client,
      expiredStorage.client,
      "abcdef1234567890",
      { contentType: "image/png", fileSizeBytes: 1000 },
    );
    assert.equal(pendingRes.ok, false);
    if (!pendingRes.ok) assert.equal(pendingRes.error.status, 409);
    assert.equal(expiredStorage.calls.length, 0);

    const failingStorage = createFakeStorageClient({
      onUpload: () => ({ data: null, error: { message: "bucket offline" } }),
    });
    const failedRes = await createEvidenceUploadUrlForPublicRequest(
      publicClient.client,
      failingStorage.client,
      "abcdef1234567890",
      { contentType: "application/pdf", fileSizeBytes: 5000 },
      { nowMs: Date.parse("2026-06-01T00:00:00.000Z") },
    );
    assert.equal(failedRes.ok, false);
    if (!failedRes.ok) assert.equal(failedRes.error.status, 500);
  });

  it("enforces merchant ownership and returns 60s signed view URL for submission evidence", async () => {
    const evidencePath = `requests/abcdef1234567890/77777777-7777-4777-8777-777777777777.png`;
    const storage = createFakeStorageClient();
    const ownedClient = createFakePaymentsClient((op) => {
      if (op.target === "merchants") return { data: merchantARow, error: null };
      return {
        data: {
          id: SUBMISSION_ID,
          evidence_object_path: evidencePath,
          payment_requests: { merchant_id: MERCHANT_A_ID, public_code: "abcdef1234567890" },
        },
        error: null,
      };
    });

    const ok = await getEvidenceViewUrlForMerchant(
      ownedClient.client,
      storage.client,
      IDENTITY_A,
      SUBMISSION_ID,
    );
    assert.equal(ok.ok, true);
    if (ok.ok) {
      assert.equal(ok.data.submissionId, SUBMISSION_ID);
      assert.equal(ok.data.objectPath, evidencePath);
      assert.equal(ok.data.expiresInSeconds, SIGNED_EVIDENCE_VIEW_EXPIRES_SECONDS);
      assert.ok(ok.data.signedUrl.includes(evidencePath));
    }

    const subOp = ownedClient.ops.find((op) => op.target === "payment_submissions");
    assert.equal(
      subOp?.columns,
      "id, evidence_object_path, payment_requests!inner(merchant_id, public_code)",
    );
    assert.deepEqual(subOp?.filters, [
      ["eq", "id", SUBMISSION_ID],
      ["eq", "payment_requests.merchant_id", MERCHANT_A_ID],
    ]);
    assert.deepEqual(storage.calls, [
      {
        kind: "view",
        bucket: PAYMENT_EVIDENCE_BUCKET,
        path: evidencePath,
        expiresIn: SIGNED_EVIDENCE_VIEW_EXPIRES_SECONDS,
      },
    ]);

    // Missing merchant workspace -> 403.
    const noMerchantStorage = createFakeStorageClient();
    const noMerchantClient = createFakePaymentsClient(() => ({ data: null, error: null }));
    const noMerchantRes = await getEvidenceViewUrlForMerchant(
      noMerchantClient.client,
      noMerchantStorage.client,
      IDENTITY_B,
      SUBMISSION_ID,
    );
    assert.equal(noMerchantRes.ok, false);
    if (!noMerchantRes.ok) assert.equal(noMerchantRes.error.status, 403);
    assert.equal(noMerchantStorage.calls.length, 0);

    // Other merchant's submission -> 404 (both missing row and mismatched join guard).
    const otherMerchantClient = createFakePaymentsClient((op) => {
      if (op.target === "merchants") return { data: merchantARow, error: null };
      return {
        data: {
          id: SUBMISSION_ID,
          evidence_object_path: evidencePath,
          payment_requests: {
            merchant_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
            public_code: "abcdef1234567890",
          },
        },
        error: null,
      };
    });
    const otherRes = await getEvidenceViewUrlForMerchant(
      otherMerchantClient.client,
      noMerchantStorage.client,
      IDENTITY_A,
      SUBMISSION_ID,
    );
    assert.equal(otherRes.ok, false);
    if (!otherRes.ok) assert.equal(otherRes.error.status, 404);
    assert.equal(noMerchantStorage.calls.length, 0);

    // Submission with no evidence -> 404.
    const noEvidenceClient = createFakePaymentsClient((op) => {
      if (op.target === "merchants") return { data: merchantARow, error: null };
      return {
        data: {
          id: SUBMISSION_ID,
          evidence_object_path: null,
          payment_requests: { merchant_id: MERCHANT_A_ID, public_code: "abcdef1234567890" },
        },
        error: null,
      };
    });
    const noEvidenceRes = await getEvidenceViewUrlForMerchant(
      noEvidenceClient.client,
      noMerchantStorage.client,
      IDENTITY_A,
      SUBMISSION_ID,
    );
    assert.equal(noEvidenceRes.ok, false);
    if (!noEvidenceRes.ok) assert.equal(noEvidenceRes.error.status, 404);
    assert.equal(noMerchantStorage.calls.length, 0);
  });

  it("forwards validated Idempotency-Key to submit_payment_reference RPC and rejects invalid keys", async () => {
    const { client, ops } = createFakePaymentsClient(() => ({
      data: [
        {
          submission_id: SUBMISSION_ID,
          status: "pending_review",
          message: "Submission received and awaiting review.",
        },
      ],
      error: null,
    }));

    const withKey = await submitPublicPaymentReference(
      client,
      "abcdef1234567890",
      {
        providerName: "Telebirr",
        transactionReference: "REF-IDEMP-1",
        submittedAmountMinor: 8000,
        currency: "ETB",
        evidenceObjectPath: null,
      },
      "  idem-key-123  ",
    );
    assert.equal(withKey.ok, true);
    assert.deepEqual(ops[0]?.payload, {
      p_public_code: "abcdef1234567890",
      p_provider_name: "Telebirr",
      p_transaction_reference: "REF-IDEMP-1",
      p_submitted_amount_minor: 8000,
      p_currency: "ETB",
      p_evidence_object_path: null,
      p_idempotency_key: "idem-key-123",
    });

    const withoutKey = await submitPublicPaymentReference(client, "abcdef1234567890", {
      providerName: "Telebirr",
      transactionReference: "REF-IDEMP-2",
      submittedAmountMinor: 8000,
      currency: "ETB",
      evidenceObjectPath: null,
    });
    assert.equal(withoutKey.ok, true);
    assert.equal((ops[1]?.payload as Record<string, unknown>).p_idempotency_key, null);

    const badKey = await submitPublicPaymentReference(
      client,
      "abcdef1234567890",
      {
        providerName: "Telebirr",
        transactionReference: "REF-IDEMP-3",
        submittedAmountMinor: 8000,
        currency: "ETB",
        evidenceObjectPath: null,
      },
      "   ",
    );
    assert.equal(badKey.ok, false);
    if (!badKey.ok) assert.equal(badKey.error.status, 400);
    assert.equal(ops.length, 2);
  });
});
