import type { SupabaseClient } from "@supabase/supabase-js";
import type { VerifiedIdentity } from "../auth/flows";
import type {
  Database,
  PaymentRequestStatus,
  PaymentSubmissionStatus,
  TransactionSource,
  TransactionType,
} from "../supabase/database.types";
import { fail, mapDatabaseQueryError, mapWorkflowRpcError, type ServiceResult } from "./errors";
import {
  createEvidenceUploadUrlSchema,
  createManualTransactionSchema,
  createPaymentRequestSchema,
  EVIDENCE_CONTENT_TYPE_EXTENSIONS,
  evidenceObjectPathBelongsToRequest,
  firstValidationMessage,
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
  uuidSchema,
  type AllowedEvidenceContentType,
} from "./validation";

export type PaymentsClient = Pick<SupabaseClient<Database>, "from" | "rpc">;

export type EvidenceStorageBucketClient = {
  createSignedUploadUrl(
    path: string,
    options?: { upsert: boolean },
  ): Promise<{
    data: { signedUrl: string; token: string; path: string } | null;
    error: { message?: string } | null;
  }>;
  createSignedUrl(
    path: string,
    expiresIn: number,
  ): Promise<{
    data: { signedUrl: string } | null;
    error: { message?: string } | null;
  }>;
};

export type EvidenceStorageClient = {
  storage: {
    from(bucket: string): EvidenceStorageBucketClient;
  };
};

export type MerchantRow = Database["public"]["Tables"]["merchants"]["Row"];
export type PaymentRequestRow = Database["public"]["Tables"]["payment_requests"]["Row"];
export type PaymentSubmissionRow = Database["public"]["Tables"]["payment_submissions"]["Row"];
export type TransactionRow = Database["public"]["Tables"]["transactions"]["Row"];

export type SummaryTransactionInput = Pick<
  TransactionRow,
  "transaction_type" | "source" | "amount_minor" | "currency"
>;

export type PaymentRequestDTO = {
  id: string;
  merchantId: string;
  publicCode: string;
  description: string;
  amountMinor: number;
  currency: string;
  status: PaymentRequestStatus;
  expiresAt: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
};

export type PaymentSubmissionDTO = {
  id: string;
  paymentRequestId: string;
  customerUserId: string | null;
  providerName: string | null;
  transactionReference: string | null;
  evidenceObjectPath: string | null;
  submittedAmountMinor: number | null;
  currency: string | null;
  status: PaymentSubmissionStatus;
  reviewReason: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type PaymentRequestSummaryDTO = {
  id: string;
  publicCode: string;
  description: string;
  amountMinor: number;
  currency: string;
  status: PaymentRequestStatus;
};

export type EnrichedPaymentSubmissionDTO = PaymentSubmissionDTO & {
  paymentRequest: PaymentRequestSummaryDTO;
};

export type TransactionDTO = {
  id: string;
  merchantId: string | null;
  ownerUserId: string;
  paymentSubmissionId: string | null;
  receiptId: string | null;
  transactionType: TransactionType;
  description: string;
  category: string | null;
  amountMinor: number;
  currency: string;
  occurredAt: string;
  source: TransactionSource;
  createdAt: string;
  updatedAt: string;
};

export type PublicPaymentRequestDTO = {
  publicCode: string;
  description: string;
  amountMinor: number;
  currency: string;
  status: string;
  expiresAt: string | null;
  merchantDisplayName: string;
};

export type SubmitPaymentResponseDTO = {
  id: string;
  status: string;
  message: string;
};

export type EvidenceUploadUrlDTO = {
  bucket: string;
  objectPath: string;
  signedUrl: string;
  token: string;
  contentType: AllowedEvidenceContentType;
  maxFileSizeBytes: number;
};

export type EvidenceViewUrlDTO = {
  submissionId: string;
  objectPath: string;
  signedUrl: string;
  expiresInSeconds: number;
};

export type ReviewSubmissionResponseDTO = {
  submissionId: string;
  status: string;
  requestStatus: string;
  transactionId: string | null;
  message: string;
};

export type PaginatedResult<T> = {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

export type CurrencySummary = {
  currency: string;
  incomeMinor: number;
  expenseMinor: number;
  netMinor: number;
  manualIncomeMinor: number;
  providerIncomeMinor: number;
  receiptIncomeMinor: number;
  transactionCount: number;
  incomeCount: number;
  expenseCount: number;
};

export type ReportsSummaryDTO = {
  byCurrency: CurrencySummary[];
  totalTransactions: number;
  filters: {
    currency: string | null;
    from: string | null;
    to: string | null;
  };
};

const MERCHANT_COLUMNS = "id, owner_user_id, display_name, business_type, created_at, updated_at";
const PAYMENT_REQUEST_COLUMNS =
  "id, merchant_id, public_code, description, amount_minor, currency, status, expires_at, created_by, created_at, updated_at";
const PAYMENT_SUBMISSION_COLUMNS =
  "id, payment_request_id, customer_user_id, provider_name, transaction_reference, evidence_object_path, submitted_amount_minor, currency, status, review_reason, reviewed_by, reviewed_at, created_at, updated_at";
const PAYMENT_SUBMISSION_WITH_REQUEST_COLUMNS = `${PAYMENT_SUBMISSION_COLUMNS}, payment_requests!inner(id, public_code, description, amount_minor, currency, status, merchant_id)`;
const TRANSACTION_COLUMNS =
  "id, merchant_id, owner_user_id, payment_submission_id, receipt_id, transaction_type, description, category, amount_minor, currency, occurred_at, source, created_at, updated_at";
const SUMMARY_COLUMNS = "transaction_type, source, amount_minor, currency";

const SUMMARY_BATCH_SIZE = 1000;
const SUMMARY_MAX_BATCHES = 50;
const ZERO_BIGINT = BigInt(0);

function trimCurrency(value: string): string {
  return value.trim().toUpperCase();
}

function escapeLikePattern(value: string): string {
  return value.replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_");
}

function toSafeMinorNumber(value: bigint): number | null {
  const maxSafe = BigInt(Number.MAX_SAFE_INTEGER);
  const minSafe = BigInt(Number.MIN_SAFE_INTEGER);
  if (value > maxSafe || value < minSafe) return null;
  return Number(value);
}

function parseRowAmountMinor(value: unknown): bigint | null {
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value) || value <= 0) return null;
    return BigInt(value);
  }
  if (typeof value === "string" && /^\d+$/.test(value)) {
    const parsed = BigInt(value);
    return parsed > ZERO_BIGINT ? parsed : null;
  }
  return null;
}

function mapPaymentRequest(row: PaymentRequestRow): PaymentRequestDTO {
  return {
    id: row.id,
    merchantId: row.merchant_id,
    publicCode: row.public_code,
    description: row.description,
    amountMinor: row.amount_minor,
    currency: trimCurrency(row.currency),
    status: row.status,
    expiresAt: row.expires_at,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

type SelectedPaymentSubmissionRow = Omit<PaymentSubmissionRow, "idempotency_key">;

function mapPaymentSubmission(row: SelectedPaymentSubmissionRow): PaymentSubmissionDTO {
  return {
    id: row.id,
    paymentRequestId: row.payment_request_id,
    customerUserId: row.customer_user_id,
    providerName: row.provider_name,
    transactionReference: row.transaction_reference,
    evidenceObjectPath: row.evidence_object_path,
    submittedAmountMinor: row.submitted_amount_minor,
    currency: row.currency ? trimCurrency(row.currency) : null,
    status: row.status,
    reviewReason: row.review_reason,
    reviewedBy: row.reviewed_by,
    reviewedAt: row.reviewed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapTransaction(row: TransactionRow): TransactionDTO {
  return {
    id: row.id,
    merchantId: row.merchant_id,
    ownerUserId: row.owner_user_id,
    paymentSubmissionId: row.payment_submission_id,
    receiptId: row.receipt_id,
    transactionType: row.transaction_type,
    description: row.description,
    category: row.category,
    amountMinor: row.amount_minor,
    currency: trimCurrency(row.currency),
    occurredAt: row.occurred_at,
    source: row.source,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Resolve the merchant workspace owned by the server-verified identity.
 * Never accepts or trusts a client-supplied merchant_id.
 */
export async function resolveOwnedMerchant(
  client: Pick<SupabaseClient<Database>, "from">,
  identity: Pick<VerifiedIdentity, "userId">,
): Promise<ServiceResult<MerchantRow>> {
  const { data, error } = await client
    .from("merchants")
    .select(MERCHANT_COLUMNS)
    .eq("owner_user_id", identity.userId)
    .maybeSingle();

  if (error) {
    return {
      ok: false,
      error: mapDatabaseQueryError(error, "We couldn't verify your merchant workspace."),
    };
  }

  if (!data || data.owner_user_id !== identity.userId) {
    return fail(
      403,
      "FORBIDDEN",
      "Create a merchant workspace before accessing merchant payment records.",
    );
  }

  return { ok: true, data };
}

/**
 * Deterministic integer minor-unit aggregation using BigInt internally so
 * floating-point rounding is impossible. Groups strictly by currency.
 */
export function calculateTransactionsSummary(
  rows: ReadonlyArray<SummaryTransactionInput>,
): ServiceResult<{ byCurrency: CurrencySummary[]; totalTransactions: number }> {
  type Bucket = {
    incomeMinor: bigint;
    expenseMinor: bigint;
    manualIncomeMinor: bigint;
    providerIncomeMinor: bigint;
    receiptIncomeMinor: bigint;
    transactionCount: number;
    incomeCount: number;
    expenseCount: number;
  };

  const buckets = new Map<string, Bucket>();

  for (const row of rows) {
    const amount = parseRowAmountMinor(row.amount_minor);
    if (amount === null) {
      return fail(
        500,
        "INTERNAL_ERROR",
        "Encountered an invalid transaction amount while summarizing.",
      );
    }

    const currency = trimCurrency(row.currency);
    let bucket = buckets.get(currency);
    if (!bucket) {
      bucket = {
        incomeMinor: ZERO_BIGINT,
        expenseMinor: ZERO_BIGINT,
        manualIncomeMinor: ZERO_BIGINT,
        providerIncomeMinor: ZERO_BIGINT,
        receiptIncomeMinor: ZERO_BIGINT,
        transactionCount: 0,
        incomeCount: 0,
        expenseCount: 0,
      };
      buckets.set(currency, bucket);
    }

    bucket.transactionCount += 1;

    if (row.transaction_type === "income") {
      bucket.incomeMinor += amount;
      bucket.incomeCount += 1;
      if (row.source === "manual") {
        bucket.manualIncomeMinor += amount;
      } else if (row.source === "payment_provider") {
        bucket.providerIncomeMinor += amount;
      } else if (row.source === "receipt") {
        bucket.receiptIncomeMinor += amount;
      }
    } else if (row.transaction_type === "expense") {
      bucket.expenseMinor += amount;
      bucket.expenseCount += 1;
    } else {
      return fail(
        500,
        "INTERNAL_ERROR",
        "Encountered an invalid transaction type while summarizing.",
      );
    }
  }

  const byCurrency: CurrencySummary[] = [];
  for (const [currency, bucket] of [...buckets.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const incomeMinor = toSafeMinorNumber(bucket.incomeMinor);
    const expenseMinor = toSafeMinorNumber(bucket.expenseMinor);
    const netMinor = toSafeMinorNumber(bucket.incomeMinor - bucket.expenseMinor);
    const manualIncomeMinor = toSafeMinorNumber(bucket.manualIncomeMinor);
    const providerIncomeMinor = toSafeMinorNumber(bucket.providerIncomeMinor);
    const receiptIncomeMinor = toSafeMinorNumber(bucket.receiptIncomeMinor);

    if (
      incomeMinor === null ||
      expenseMinor === null ||
      netMinor === null ||
      manualIncomeMinor === null ||
      providerIncomeMinor === null ||
      receiptIncomeMinor === null
    ) {
      return fail(500, "INTERNAL_ERROR", "Summary total exceeds the safe integer range.");
    }

    byCurrency.push({
      currency,
      incomeMinor,
      expenseMinor,
      netMinor,
      manualIncomeMinor,
      providerIncomeMinor,
      receiptIncomeMinor,
      transactionCount: bucket.transactionCount,
      incomeCount: bucket.incomeCount,
      expenseCount: bucket.expenseCount,
    });
  }

  return {
    ok: true,
    data: {
      byCurrency,
      totalTransactions: rows.length,
    },
  };
}

export async function createPaymentRequestForMerchant(
  client: Pick<SupabaseClient<Database>, "from">,
  identity: Pick<VerifiedIdentity, "userId">,
  rawInput: unknown,
  nowMs: number = Date.now(),
): Promise<ServiceResult<PaymentRequestDTO>> {
  const parsed = createPaymentRequestSchema.safeParse(rawInput);
  if (!parsed.success) {
    return fail(400, "BAD_REQUEST", firstValidationMessage(parsed.error));
  }

  if (parsed.data.expiresAt !== null && Date.parse(parsed.data.expiresAt) <= nowMs) {
    return fail(400, "BAD_REQUEST", "Expiry timestamp must be in the future.");
  }

  const merchantResult = await resolveOwnedMerchant(client, identity);
  if (!merchantResult.ok) return merchantResult;

  // Matches the exact column-level INSERT grant in 0004_financial_rls_and_workflows.sql.
  // id, public_code, status, and timestamps are generated by PostgreSQL.
  const { data, error } = await client
    .from("payment_requests")
    .insert({
      merchant_id: merchantResult.data.id,
      description: parsed.data.description,
      amount_minor: parsed.data.amountMinor,
      currency: parsed.data.currency,
      expires_at: parsed.data.expiresAt,
      created_by: identity.userId,
    })
    .select(PAYMENT_REQUEST_COLUMNS)
    .single();

  if (error || !data) {
    return {
      ok: false,
      error: mapDatabaseQueryError(error, "We couldn't create the payment request."),
    };
  }

  return { ok: true, data: mapPaymentRequest(data) };
}

export async function listPaymentRequestsForMerchant(
  client: Pick<SupabaseClient<Database>, "from">,
  identity: Pick<VerifiedIdentity, "userId">,
  rawQuery: Record<string, string | undefined>,
): Promise<ServiceResult<PaginatedResult<PaymentRequestDTO>>> {
  const parsed = listPaymentRequestsQuerySchema.safeParse(rawQuery);
  if (!parsed.success) {
    return fail(400, "BAD_REQUEST", firstValidationMessage(parsed.error));
  }

  const merchantResult = await resolveOwnedMerchant(client, identity);
  if (!merchantResult.ok) return merchantResult;

  const { page, pageSize, status } = parsed.data;
  const fromIdx = (page - 1) * pageSize;
  const toIdx = fromIdx + pageSize - 1;

  let query = client
    .from("payment_requests")
    .select(PAYMENT_REQUEST_COLUMNS, { count: "exact" })
    .eq("merchant_id", merchantResult.data.id);

  if (status) {
    query = query.eq("status", status);
  }

  const { data, error, count } = await query
    .order("created_at", { ascending: false })
    .range(fromIdx, toIdx);

  if (error) {
    return {
      ok: false,
      error: mapDatabaseQueryError(error, "We couldn't load payment requests."),
    };
  }

  const total = count ?? 0;
  const totalPages = total === 0 ? 0 : Math.ceil(total / pageSize);

  return {
    ok: true,
    data: {
      items: (data ?? []).map(mapPaymentRequest),
      page,
      pageSize,
      total,
      totalPages,
    },
  };
}

export async function getPaymentRequestDetailForMerchant(
  client: Pick<SupabaseClient<Database>, "from">,
  identity: Pick<VerifiedIdentity, "userId">,
  rawId: string,
): Promise<ServiceResult<{ request: PaymentRequestDTO; submissions: PaymentSubmissionDTO[] }>> {
  const parsedId = uuidSchema.safeParse(rawId);
  if (!parsedId.success) {
    return fail(400, "BAD_REQUEST", firstValidationMessage(parsedId.error));
  }

  const merchantResult = await resolveOwnedMerchant(client, identity);
  if (!merchantResult.ok) return merchantResult;

  const requestResult = await client
    .from("payment_requests")
    .select(PAYMENT_REQUEST_COLUMNS)
    .eq("id", parsedId.data)
    .eq("merchant_id", merchantResult.data.id)
    .maybeSingle();

  if (requestResult.error) {
    return {
      ok: false,
      error: mapDatabaseQueryError(requestResult.error, "We couldn't load this payment request."),
    };
  }

  if (!requestResult.data) {
    return fail(404, "NOT_FOUND", "Payment request not found.");
  }

  const submissionsResult = await client
    .from("payment_submissions")
    .select(PAYMENT_SUBMISSION_COLUMNS)
    .eq("payment_request_id", requestResult.data.id)
    .order("created_at", { ascending: false });

  if (submissionsResult.error) {
    return {
      ok: false,
      error: mapDatabaseQueryError(
        submissionsResult.error,
        "We couldn't load payment submissions.",
      ),
    };
  }

  return {
    ok: true,
    data: {
      request: mapPaymentRequest(requestResult.data),
      submissions: (submissionsResult.data ?? []).map(mapPaymentSubmission),
    },
  };
}

export async function listPaymentSubmissionsForMerchant(
  client: Pick<SupabaseClient<Database>, "from">,
  identity: Pick<VerifiedIdentity, "userId">,
  rawQuery: Record<string, string | undefined>,
): Promise<ServiceResult<PaginatedResult<EnrichedPaymentSubmissionDTO>>> {
  const parsed = listPaymentSubmissionsQuerySchema.safeParse(rawQuery);
  if (!parsed.success) {
    return fail(400, "BAD_REQUEST", firstValidationMessage(parsed.error));
  }

  const merchantResult = await resolveOwnedMerchant(client, identity);
  if (!merchantResult.ok) return merchantResult;

  const { page, pageSize, status } = parsed.data;
  const fromIdx = (page - 1) * pageSize;
  const toIdx = fromIdx + pageSize - 1;

  let query = client
    .from("payment_submissions")
    .select(PAYMENT_SUBMISSION_WITH_REQUEST_COLUMNS, { count: "exact" })
    .eq("payment_requests.merchant_id", merchantResult.data.id);

  if (status) {
    query = query.eq("status", status);
  }

  const { data, error, count } = await query
    .order("created_at", { ascending: false })
    .range(fromIdx, toIdx);

  if (error) {
    return {
      ok: false,
      error: mapDatabaseQueryError(error, "We couldn't load payment submissions."),
    };
  }

  type JoinedRequestRow = Pick<
    PaymentRequestRow,
    "id" | "public_code" | "description" | "amount_minor" | "currency" | "status" | "merchant_id"
  >;
  type JoinedSubmissionRow = SelectedPaymentSubmissionRow & {
    payment_requests?: JoinedRequestRow | JoinedRequestRow[] | null;
  };

  const items: EnrichedPaymentSubmissionDTO[] = [];
  for (const rawRow of (data ?? []) as unknown as JoinedSubmissionRow[]) {
    const joined = Array.isArray(rawRow.payment_requests)
      ? rawRow.payment_requests[0]
      : rawRow.payment_requests;
    if (!joined || joined.merchant_id !== merchantResult.data.id) {
      return fail(500, "INTERNAL_ERROR", "Encountered an invalid submission record.");
    }
    items.push({
      ...mapPaymentSubmission(rawRow),
      paymentRequest: {
        id: joined.id,
        publicCode: joined.public_code,
        description: joined.description,
        amountMinor: joined.amount_minor,
        currency: trimCurrency(joined.currency),
        status: joined.status,
      },
    });
  }

  const total = count ?? 0;
  const totalPages = total === 0 ? 0 : Math.ceil(total / pageSize);

  return {
    ok: true,
    data: {
      items,
      page,
      pageSize,
      total,
      totalPages,
    },
  };
}

export async function reviewPaymentSubmissionForMerchant(
  client: PaymentsClient,
  identity: Pick<VerifiedIdentity, "userId">,
  rawSubmissionId: string,
  rawInput: unknown,
): Promise<ServiceResult<ReviewSubmissionResponseDTO>> {
  const parsedId = uuidSchema.safeParse(rawSubmissionId);
  if (!parsedId.success) {
    return fail(400, "BAD_REQUEST", firstValidationMessage(parsedId.error));
  }

  const parsedInput = reviewSubmissionSchema.safeParse(rawInput);
  if (!parsedInput.success) {
    return fail(400, "BAD_REQUEST", firstValidationMessage(parsedInput.error));
  }

  const merchantResult = await resolveOwnedMerchant(client, identity);
  if (!merchantResult.ok) return merchantResult;

  // The RPC enforces owner_user_id = auth.uid(), rejects 'verified', requires
  // a rejection reason, writes the income transaction (source='manual'), and
  // appends an audit_events row atomically.
  const { data, error } = await client.rpc("review_payment_submission", {
    p_submission_id: parsedId.data,
    p_decision: parsedInput.data.decision,
    p_reason: parsedInput.data.reason,
  });

  if (error) {
    return { ok: false, error: mapWorkflowRpcError(error, "review") };
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (!row) {
    return fail(500, "INTERNAL_ERROR", "We couldn't record your review decision.");
  }

  return {
    ok: true,
    data: {
      submissionId: row.submission_id,
      status: row.status,
      requestStatus: row.request_status,
      transactionId: row.transaction_id,
      message: row.message,
    },
  };
}

export async function listTransactionsForMerchant(
  client: Pick<SupabaseClient<Database>, "from">,
  identity: Pick<VerifiedIdentity, "userId">,
  rawQuery: Record<string, string | undefined>,
): Promise<ServiceResult<PaginatedResult<TransactionDTO>>> {
  const parsed = listTransactionsQuerySchema.safeParse(rawQuery);
  if (!parsed.success) {
    return fail(400, "BAD_REQUEST", firstValidationMessage(parsed.error));
  }

  const merchantResult = await resolveOwnedMerchant(client, identity);
  if (!merchantResult.ok) return merchantResult;

  const { page, pageSize, type, source, currency, category, q, from, to } = parsed.data;
  const fromIdx = (page - 1) * pageSize;
  const toIdx = fromIdx + pageSize - 1;

  let query = client
    .from("transactions")
    .select(TRANSACTION_COLUMNS, { count: "exact" })
    .eq("merchant_id", merchantResult.data.id);

  if (type) query = query.eq("transaction_type", type);
  if (source) query = query.eq("source", source);
  if (currency) query = query.eq("currency", currency);
  if (category) query = query.eq("category", category);
  if (q) query = query.ilike("description", `%${escapeLikePattern(q)}%`);
  if (from) query = query.gte("occurred_at", from);
  if (to) query = query.lte("occurred_at", to);

  const { data, error, count } = await query
    .order("occurred_at", { ascending: false })
    .range(fromIdx, toIdx);

  if (error) {
    return {
      ok: false,
      error: mapDatabaseQueryError(error, "We couldn't load transactions."),
    };
  }

  const total = count ?? 0;
  const totalPages = total === 0 ? 0 : Math.ceil(total / pageSize);

  return {
    ok: true,
    data: {
      items: (data ?? []).map(mapTransaction),
      page,
      pageSize,
      total,
      totalPages,
    },
  };
}

export async function createManualTransactionForMerchant(
  client: PaymentsClient,
  identity: Pick<VerifiedIdentity, "userId">,
  rawInput: unknown,
): Promise<ServiceResult<TransactionDTO>> {
  const parsed = createManualTransactionSchema.safeParse(rawInput);
  if (!parsed.success) {
    return fail(400, "BAD_REQUEST", firstValidationMessage(parsed.error));
  }

  const merchantResult = await resolveOwnedMerchant(client, identity);
  if (!merchantResult.ok) return merchantResult;

  const { data, error } = await client.rpc("create_manual_transaction", {
    p_transaction_type: parsed.data.transactionType,
    p_description: parsed.data.description,
    p_amount_minor: parsed.data.amountMinor,
    p_currency: parsed.data.currency,
    p_category: parsed.data.category,
    p_occurred_at: parsed.data.occurredAt,
  });

  if (error) {
    return { ok: false, error: mapWorkflowRpcError(error, "transaction") };
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (!row) {
    return fail(500, "INTERNAL_ERROR", "We couldn't record the transaction.");
  }

  return { ok: true, data: mapTransaction(row) };
}

export async function getReportsSummaryForMerchant(
  client: Pick<SupabaseClient<Database>, "from">,
  identity: Pick<VerifiedIdentity, "userId">,
  rawQuery: Record<string, string | undefined>,
): Promise<ServiceResult<ReportsSummaryDTO>> {
  const parsed = reportsSummaryQuerySchema.safeParse(rawQuery);
  if (!parsed.success) {
    return fail(400, "BAD_REQUEST", firstValidationMessage(parsed.error));
  }

  const merchantResult = await resolveOwnedMerchant(client, identity);
  if (!merchantResult.ok) return merchantResult;

  const { currency, from, to } = parsed.data;
  const allRows: SummaryTransactionInput[] = [];

  for (let batch = 0; batch < SUMMARY_MAX_BATCHES; batch += 1) {
    const start = batch * SUMMARY_BATCH_SIZE;
    const end = start + SUMMARY_BATCH_SIZE - 1;

    let query = client
      .from("transactions")
      .select(SUMMARY_COLUMNS)
      .eq("merchant_id", merchantResult.data.id);

    if (currency) query = query.eq("currency", currency);
    if (from) query = query.gte("occurred_at", from);
    if (to) query = query.lte("occurred_at", to);

    const { data, error } = await query
      .order("occurred_at", { ascending: false })
      .order("id", { ascending: false })
      .range(start, end);

    if (error) {
      return {
        ok: false,
        error: mapDatabaseQueryError(error, "We couldn't calculate the transaction summary."),
      };
    }

    const batchRows = data ?? [];
    allRows.push(...batchRows);

    if (batchRows.length < SUMMARY_BATCH_SIZE) {
      break;
    }

    if (batch === SUMMARY_MAX_BATCHES - 1) {
      return fail(
        400,
        "BAD_REQUEST",
        "Too many transactions in the selected range. Narrow the date filter and try again.",
      );
    }
  }

  const summaryResult = calculateTransactionsSummary(allRows);
  if (!summaryResult.ok) return summaryResult;

  return {
    ok: true,
    data: {
      byCurrency: summaryResult.data.byCurrency,
      totalTransactions: summaryResult.data.totalTransactions,
      filters: {
        currency: currency ?? null,
        from: from ?? null,
        to: to ?? null,
      },
    },
  };
}

export async function getPublicPaymentRequest(
  client: Pick<SupabaseClient<Database>, "rpc">,
  rawPublicCode: string,
): Promise<ServiceResult<PublicPaymentRequestDTO>> {
  const parsedCode = publicCodeSchema.safeParse(rawPublicCode);
  if (!parsedCode.success) {
    return fail(400, "BAD_REQUEST", firstValidationMessage(parsedCode.error));
  }

  const { data, error } = await client.rpc("get_public_payment_request", {
    p_public_code: parsedCode.data,
  });

  if (error) {
    return { ok: false, error: mapWorkflowRpcError(error, "public_lookup") };
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (!row) {
    return fail(404, "NOT_FOUND", "Payment request not found.");
  }

  return {
    ok: true,
    data: {
      publicCode: row.public_code,
      description: row.description,
      amountMinor: row.amount_minor,
      currency: trimCurrency(row.currency),
      status: row.status,
      expiresAt: row.expires_at,
      merchantDisplayName: row.merchant_display_name,
    },
  };
}

/**
 * Build a server-generated, unguessable storage object path scoped to the
 * payment request's public code. Never uses client-supplied filenames or paths.
 */
export function buildEvidenceObjectPath(
  publicCode: string,
  contentType: AllowedEvidenceContentType,
  id: string = crypto.randomUUID(),
): string {
  const extension = EVIDENCE_CONTENT_TYPE_EXTENSIONS[contentType];
  return `requests/${publicCode}/${id}.${extension}`;
}

export async function createEvidenceUploadUrlForPublicRequest(
  publicClient: Pick<SupabaseClient<Database>, "rpc">,
  storageClient: EvidenceStorageClient,
  rawPublicCode: string,
  rawInput: unknown,
  options: { generateId?: () => string; nowMs?: number } = {},
): Promise<ServiceResult<EvidenceUploadUrlDTO>> {
  const parsedCode = publicCodeSchema.safeParse(rawPublicCode);
  if (!parsedCode.success) {
    return fail(400, "BAD_REQUEST", firstValidationMessage(parsedCode.error));
  }

  const parsedInput = createEvidenceUploadUrlSchema.safeParse(rawInput);
  if (!parsedInput.success) {
    return fail(400, "BAD_REQUEST", firstValidationMessage(parsedInput.error));
  }

  const requestResult = await getPublicPaymentRequest(publicClient, parsedCode.data);
  if (!requestResult.ok) return requestResult;

  const { status, expiresAt } = requestResult.data;
  const nowMs = options.nowMs ?? Date.now();
  if (status === "expired" || (expiresAt !== null && Date.parse(expiresAt) <= nowMs)) {
    return fail(400, "BAD_REQUEST", "This payment request has expired.");
  }
  if (status === "pending_review" || status === "submitted") {
    return fail(409, "CONFLICT", "This payment request already has a submission awaiting review.");
  }
  if (status !== "created") {
    return fail(409, "CONFLICT", "This payment request is already closed.");
  }

  const generatedId = options.generateId ? options.generateId() : crypto.randomUUID();
  const objectPath = buildEvidenceObjectPath(
    requestResult.data.publicCode,
    parsedInput.data.contentType,
    generatedId,
  );

  const { data, error } = await storageClient.storage
    .from(PAYMENT_EVIDENCE_BUCKET)
    .createSignedUploadUrl(objectPath, { upsert: false });

  if (error || !data?.signedUrl || !data.token) {
    return fail(500, "INTERNAL_ERROR", "We couldn't prepare an evidence upload URL right now.");
  }

  return {
    ok: true,
    data: {
      bucket: PAYMENT_EVIDENCE_BUCKET,
      objectPath: data.path || objectPath,
      signedUrl: data.signedUrl,
      token: data.token,
      contentType: parsedInput.data.contentType,
      maxFileSizeBytes: MAX_EVIDENCE_FILE_SIZE_BYTES,
    },
  };
}

export async function getEvidenceViewUrlForMerchant(
  client: Pick<SupabaseClient<Database>, "from">,
  storageClient: EvidenceStorageClient,
  identity: Pick<VerifiedIdentity, "userId">,
  rawSubmissionId: string,
  options: { expiresInSeconds?: number } = {},
): Promise<ServiceResult<EvidenceViewUrlDTO>> {
  const parsedId = uuidSchema.safeParse(rawSubmissionId);
  if (!parsedId.success) {
    return fail(400, "BAD_REQUEST", firstValidationMessage(parsedId.error));
  }

  const merchantResult = await resolveOwnedMerchant(client, identity);
  if (!merchantResult.ok) return merchantResult;

  const { data, error } = await client
    .from("payment_submissions")
    .select("id, evidence_object_path, payment_requests!inner(merchant_id, public_code)")
    .eq("id", parsedId.data)
    .eq("payment_requests.merchant_id", merchantResult.data.id)
    .maybeSingle();

  if (error) {
    return {
      ok: false,
      error: mapDatabaseQueryError(error, "We couldn't load this payment submission."),
    };
  }

  if (!data) {
    return fail(404, "NOT_FOUND", "Payment submission not found.");
  }

  type JoinedMerchant = { merchant_id: string; public_code: string };
  const row = data as unknown as {
    id: string;
    evidence_object_path: string | null;
    payment_requests?: JoinedMerchant | JoinedMerchant[] | null;
  };
  const joined = Array.isArray(row.payment_requests)
    ? row.payment_requests[0]
    : row.payment_requests;

  if (!joined || joined.merchant_id !== merchantResult.data.id) {
    return fail(404, "NOT_FOUND", "Payment submission not found.");
  }

  const evidencePath = row.evidence_object_path ?? "";
  if (!evidencePath) {
    return fail(404, "NOT_FOUND", "No evidence file is attached to this submission.");
  }

  if (!evidenceObjectPathBelongsToRequest(evidencePath, joined.public_code)) {
    return fail(500, "INTERNAL_ERROR", "Stored evidence path is invalid.");
  }

  const expiresInSeconds = options.expiresInSeconds ?? SIGNED_EVIDENCE_VIEW_EXPIRES_SECONDS;
  const signedResult = await storageClient.storage
    .from(PAYMENT_EVIDENCE_BUCKET)
    .createSignedUrl(evidencePath, expiresInSeconds);

  if (signedResult.error || !signedResult.data?.signedUrl) {
    return fail(500, "INTERNAL_ERROR", "We couldn't generate an evidence viewing link right now.");
  }

  return {
    ok: true,
    data: {
      submissionId: row.id,
      objectPath: evidencePath,
      signedUrl: signedResult.data.signedUrl,
      expiresInSeconds,
    },
  };
}

export async function submitPublicPaymentReference(
  client: Pick<SupabaseClient<Database>, "rpc">,
  rawPublicCode: string,
  rawInput: unknown,
  rawIdempotencyKey?: string | null,
): Promise<ServiceResult<SubmitPaymentResponseDTO>> {
  const parsedCode = publicCodeSchema.safeParse(rawPublicCode);
  if (!parsedCode.success) {
    return fail(400, "BAD_REQUEST", firstValidationMessage(parsedCode.error));
  }

  const parsedInput = submitPaymentReferenceSchema.safeParse(rawInput);
  if (!parsedInput.success) {
    return fail(400, "BAD_REQUEST", firstValidationMessage(parsedInput.error));
  }

  const evidencePath = parsedInput.data.evidenceObjectPath;
  if (evidencePath !== null && !evidenceObjectPathBelongsToRequest(evidencePath, parsedCode.data)) {
    return fail(400, "BAD_REQUEST", "Invalid evidence object path for this payment request.");
  }

  let idempotencyKey: string | null = null;
  if (rawIdempotencyKey !== undefined && rawIdempotencyKey !== null) {
    const parsedKey = idempotencyKeySchema.safeParse(rawIdempotencyKey);
    if (!parsedKey.success) {
      return fail(400, "BAD_REQUEST", firstValidationMessage(parsedKey.error));
    }
    idempotencyKey = parsedKey.data;
  }

  const { data, error } = await client.rpc("submit_payment_reference", {
    p_public_code: parsedCode.data,
    p_provider_name: parsedInput.data.providerName,
    p_transaction_reference: parsedInput.data.transactionReference,
    p_submitted_amount_minor: parsedInput.data.submittedAmountMinor,
    p_currency: parsedInput.data.currency,
    p_evidence_object_path: parsedInput.data.evidenceObjectPath,
    p_idempotency_key: idempotencyKey,
  });

  if (error) {
    return { ok: false, error: mapWorkflowRpcError(error, "submission") };
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (!row) {
    return fail(500, "INTERNAL_ERROR", "We couldn't submit your payment reference.");
  }

  return {
    ok: true,
    data: {
      id: row.submission_id,
      status: row.status,
      message: row.message,
    },
  };
}
