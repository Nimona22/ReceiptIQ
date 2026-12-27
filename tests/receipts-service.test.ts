import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mapWorkflowRpcError } from "../src/lib/payments/errors";
import {
  createManualTransactionForMerchant,
  type PaymentsClient,
} from "../src/lib/payments/service";
import { createManualTransactionSchema } from "../src/lib/payments/validation";
import {
  buildReceiptObjectPath,
  confirmReceiptFieldsForMerchant,
  createReceiptForMerchant,
  getReceiptDetailForMerchant,
  listReceiptsForMerchant,
  type ReceiptsClient,
} from "../src/lib/receipts/service";
import {
  confirmReceiptFieldsSchema,
  createReceiptSchema,
  listReceiptsQuerySchema,
  MAX_RECEIPT_FILE_SIZE_BYTES,
  RECEIPT_UPLOADS_BUCKET,
  receiptDateSchema,
  SIGNED_RECEIPT_VIEW_EXPIRES_SECONDS,
} from "../src/lib/receipts/validation";

type QueryResult = {
  data: unknown;
  error: { code?: string; message?: string } | null;
  count?: number | null;
};

type RecordedOp = {
  kind: "from" | "rpc";
  target: string;
  action?: "select" | "insert";
  payload?: unknown;
  filters: Array<[string, string, unknown]>;
  orders: Array<[string, boolean]>;
  range?: [number, number];
};

function createFakeDbClient(handler: (op: RecordedOp) => QueryResult) {
  const ops: RecordedOp[] = [];
  const client = {
    from(table: string) {
      const op: RecordedOp = { kind: "from", target: table, filters: [], orders: [] };
      ops.push(op);
      const execute = async () => handler(op);
      const builder = {
        select() {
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
  } as unknown as ReceiptsClient & PaymentsClient;
  return { client, ops };
}

function createFakeStorage(options: {
  failUpload?: boolean;
  failView?: boolean;
} = {}) {
  const calls: Array<{ kind: "upload" | "view"; bucket: string; path: string; expiresIn?: number }> = [];
  const storageClient = {
    storage: {
      from(bucket: string) {
        return {
          async createSignedUploadUrl(path: string) {
            calls.push({ kind: "upload", bucket, path });
            if (options.failUpload) {
              return { data: null, error: { message: "storage unavailable" } };
            }
            return {
              data: {
                signedUrl: `https://storage.test/upload/${path}?token=t1`,
                token: "t1",
                path,
              },
              error: null,
            };
          },
          async createSignedUrl(path: string, expiresIn: number) {
            calls.push({ kind: "view", bucket, path, expiresIn });
            if (options.failView) {
              return { data: null, error: { message: "sign failed" } };
            }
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
  return { storageClient, calls };
}

const IDENTITY_A = { userId: "11111111-1111-4111-8111-111111111111" };
const MERCHANT_A_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const RECEIPT_ID = "55555555-5555-4555-8555-555555555555";
const TX_ID = "66666666-6666-4666-8666-666666666666";

const merchantARow = {
  id: MERCHANT_A_ID,
  owner_user_id: IDENTITY_A.userId,
  display_name: "Campus Coffee",
  business_type: "Cafe",
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-01T00:00:00.000Z",
};

const receiptRow = {
  id: RECEIPT_ID,
  merchant_id: MERCHANT_A_ID,
  owner_user_id: IDENTITY_A.userId,
  storage_object_path: `receipts/${MERCHANT_A_ID}/file.jpg`,
  merchant_label: "Bean Supplier",
  receipt_date: "2026-05-10",
  total_minor: 50000,
  currency: "ETB  ",
  extraction_status: "not_started" as const,
  created_at: "2026-05-10T08:00:00.000Z",
  updated_at: "2026-05-10T08:00:00.000Z",
};

describe("manual transaction validation and service", () => {
  it("validates manual transaction payloads strictly using integer minor units", () => {
    const valid = createManualTransactionSchema.safeParse({
      transactionType: "expense",
      description: "  Milk delivery  ",
      amountMinor: 15000,
      currency: "etb",
      category: "  Supplies  ",
      occurredAt: "2026-05-10T09:00:00.000Z",
    });
    assert.equal(valid.success, true);
    if (valid.success) {
      assert.equal(valid.data.description, "Milk delivery");
      assert.equal(valid.data.currency, "ETB");
      assert.equal(valid.data.category, "Supplies");
    }

    assert.equal(
      createManualTransactionSchema.safeParse({
        transactionType: "income",
        description: "Cash sale",
        amountMinor: 12.5,
      }).success,
      false,
    );
    assert.equal(
      createManualTransactionSchema.safeParse({
        transactionType: "income",
        description: "Cash sale",
        amountMinor: 0,
      }).success,
      false,
    );
    assert.equal(
      createManualTransactionSchema.safeParse({
        transactionType: "refund",
        description: "Bad type",
        amountMinor: 500,
      }).success,
      false,
    );
    assert.equal(
      createManualTransactionSchema.safeParse({
        transactionType: "income",
        description: "Spoof",
        amountMinor: 500,
        source: "payment_provider",
      }).success,
      false,
    );
  });

  it("calls create_manual_transaction RPC and returns mapped TransactionDTO", async () => {
    const { client, ops } = createFakeDbClient((op) => {
      if (op.target === "merchants") return { data: merchantARow, error: null };
      return {
        data: [
          {
            id: TX_ID,
            merchant_id: MERCHANT_A_ID,
            owner_user_id: IDENTITY_A.userId,
            payment_submission_id: null,
            receipt_id: null,
            transaction_type: "income",
            description: "Counter sale",
            category: "Sales",
            amount_minor: 8500,
            currency: "ETB  ",
            occurred_at: "2026-05-10T10:00:00.000Z",
            source: "manual",
            created_at: "2026-05-10T10:00:00.000Z",
            updated_at: "2026-05-10T10:00:00.000Z",
          },
        ],
        error: null,
      };
    });

    const result = await createManualTransactionForMerchant(client, IDENTITY_A, {
      transactionType: "income",
      description: "Counter sale",
      amountMinor: 8500,
      currency: "etb",
      category: "Sales",
    });
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.data.id, TX_ID);
      assert.equal(result.data.currency, "ETB");
      assert.equal(result.data.source, "manual");
      assert.equal(result.data.amountMinor, 8500);
    }

    const rpc = ops.find((op) => op.kind === "rpc");
    assert.equal(rpc?.target, "create_manual_transaction");
    assert.deepEqual(rpc?.payload, {
      p_transaction_type: "income",
      p_description: "Counter sale",
      p_amount_minor: 8500,
      p_currency: "ETB",
      p_category: "Sales",
      p_occurred_at: null,
    });
  });
});

describe("receipts validation and service", () => {
  it("validates receipt dates, MIME types, size limits, and currency requirements", () => {
    assert.equal(receiptDateSchema.safeParse("2026-05-10").success, true);
    assert.equal(receiptDateSchema.safeParse("2026-02-31").success, false);
    assert.equal(receiptDateSchema.safeParse("05/10/2026").success, false);

    assert.equal(
      createReceiptSchema.safeParse({
        contentType: "image/jpeg",
        fileSizeBytes: MAX_RECEIPT_FILE_SIZE_BYTES,
        merchantLabel: "Supplier",
        receiptDate: "2026-05-10",
        totalMinor: 2000,
        currency: "etb",
      }).success,
      true,
    );
    assert.equal(
      createReceiptSchema.safeParse({
        contentType: "image/svg+xml",
        fileSizeBytes: 1000,
      }).success,
      false,
    );
    assert.equal(
      createReceiptSchema.safeParse({
        contentType: "image/png",
        fileSizeBytes: MAX_RECEIPT_FILE_SIZE_BYTES + 1,
      }).success,
      false,
    );
    assert.equal(
      createReceiptSchema.safeParse({
        contentType: "image/png",
        fileSizeBytes: 1000,
        totalMinor: 5000,
      }).success,
      false,
    );
    assert.equal(
      confirmReceiptFieldsSchema.safeParse({
        merchantLabel: "Shop",
        receiptDate: "2026-05-10",
        totalMinor: 5000,
        currency: null,
      }).success,
      false,
    );
    assert.equal(
      listReceiptsQuerySchema.safeParse({
        page: "1",
        pageSize: "10",
        extractionStatus: "needs_review",
      }).success,
      true,
    );
    assert.equal(
      listReceiptsQuerySchema.safeParse({ extractionStatus: "verified" }).success,
      false,
    );
  });

  it("builds receipt storage paths scoped by merchantId and creates signed upload before DB insert", async () => {
    const fixedId = "99999999-9999-4999-8999-999999999999";
    assert.equal(
      buildReceiptObjectPath(MERCHANT_A_ID, "application/pdf", fixedId),
      `receipts/${MERCHANT_A_ID}/${fixedId}.pdf`,
    );

    const { client, ops } = createFakeDbClient((op) => {
      if (op.target === "merchants") return { data: merchantARow, error: null };
      return { data: receiptRow, error: null };
    });
    const { storageClient, calls } = createFakeStorage();

    const ok = await createReceiptForMerchant(
      client,
      storageClient,
      IDENTITY_A,
      { contentType: "image/jpeg", fileSizeBytes: 120_000, merchantLabel: "Bean Supplier" },
      { generateId: () => fixedId },
    );
    assert.equal(ok.ok, true);
    if (ok.ok) {
      assert.equal(ok.data.upload.bucket, RECEIPT_UPLOADS_BUCKET);
      assert.equal(ok.data.upload.objectPath, `receipts/${MERCHANT_A_ID}/${fixedId}.jpg`);
      assert.equal(ok.data.receipt.currency, "ETB");
    }
    assert.equal(calls.length, 1);

    const insertOp = ops.find((op) => op.target === "receipts");
    assert.equal(insertOp?.action, "insert");
    assert.equal("extraction_status" in (insertOp?.payload as Record<string, unknown>), false);

    // Storage outage fails before inserting a dangling receipt row.
    const failDb = createFakeDbClient((op) => {
      if (op.target === "merchants") return { data: merchantARow, error: null };
      return { data: receiptRow, error: null };
    });
    const failStorage = createFakeStorage({ failUpload: true });
    const failed = await createReceiptForMerchant(
      failDb.client,
      failStorage.storageClient,
      IDENTITY_A,
      { contentType: "image/png", fileSizeBytes: 1000 },
    );
    assert.equal(failed.ok, false);
    if (!failed.ok) assert.equal(failed.error.status, 500);
    assert.equal(failDb.ops.some((op) => op.target === "receipts"), false);
  });

  it("lists receipts scoped by merchant_id and returns optional 60s signed view URL on detail", async () => {
    const { client, ops } = createFakeDbClient((op) => {
      if (op.target === "merchants") return { data: merchantARow, error: null };
      return { data: [receiptRow], error: null, count: 1 };
    });
    const listRes = await listReceiptsForMerchant(client, IDENTITY_A, {
      page: "1",
      pageSize: "20",
      extractionStatus: "not_started",
    });
    assert.equal(listRes.ok, true);
    const listOp = ops.find((op) => op.target === "receipts");
    assert.deepEqual(listOp?.filters, [
      ["eq", "merchant_id", MERCHANT_A_ID],
      ["eq", "extraction_status", "not_started"],
    ]);

    const detailDb = createFakeDbClient((op) => {
      if (op.target === "merchants") return { data: merchantARow, error: null };
      return { data: receiptRow, error: null };
    });
    const { storageClient, calls } = createFakeStorage();
    const detailWithUrl = await getReceiptDetailForMerchant(
      detailDb.client,
      storageClient,
      IDENTITY_A,
      RECEIPT_ID,
    );
    assert.equal(detailWithUrl.ok, true);
    if (detailWithUrl.ok) {
      assert.ok(detailWithUrl.data.signedViewUrl);
      assert.equal(detailWithUrl.data.signedViewUrlExpiresInSeconds, SIGNED_RECEIPT_VIEW_EXPIRES_SECONDS);
    }
    assert.equal(calls[0]?.expiresIn, SIGNED_RECEIPT_VIEW_EXPIRES_SECONDS);

    // Without storage client (unconfigured secret key), metadata still returns cleanly.
    const detailNoUrl = await getReceiptDetailForMerchant(
      detailDb.client,
      null,
      IDENTITY_A,
      RECEIPT_ID,
    );
    assert.equal(detailNoUrl.ok, true);
    if (detailNoUrl.ok) {
      assert.equal(detailNoUrl.data.signedViewUrl, null);
      assert.equal(detailNoUrl.data.signedViewUrlExpiresInSeconds, null);
    }

    // Missing/cross-merchant receipt -> 404.
    const missingDb = createFakeDbClient((op) => {
      if (op.target === "merchants") return { data: merchantARow, error: null };
      return { data: null, error: null };
    });
    const missingRes = await getReceiptDetailForMerchant(
      missingDb.client,
      storageClient,
      IDENTITY_A,
      RECEIPT_ID,
    );
    assert.equal(missingRes.ok, false);
    if (!missingRes.ok) assert.equal(missingRes.error.status, 404);
  });

  it("calls confirm_receipt_fields RPC and maps workflow error codes cleanly", async () => {
    const { client, ops } = createFakeDbClient((op) => {
      if (op.target === "merchants") return { data: merchantARow, error: null };
      return {
        data: [{ ...receiptRow, extraction_status: "confirmed" }],
        error: null,
      };
    });
    const res = await confirmReceiptFieldsForMerchant(client, IDENTITY_A, RECEIPT_ID, {
      merchantLabel: "Bean Supplier",
      receiptDate: "2026-05-10",
      totalMinor: 50000,
      currency: "etb",
    });
    assert.equal(res.ok, true);
    if (res.ok) assert.equal(res.data.extractionStatus, "confirmed");
    const rpc = ops.find((op) => op.kind === "rpc");
    assert.equal(rpc?.target, "confirm_receipt_fields");

    assert.equal(mapWorkflowRpcError({ code: "P0002" }, "receipt").message, "Receipt not found.");
    assert.equal(mapWorkflowRpcError({ code: "P0002" }, "transaction").message, "Transaction not found.");
    assert.equal(
      mapWorkflowRpcError({ code: "22023", message: "currency is required when total amount is provided" }, "receipt")
        .status,
      400,
    );
  });
});
