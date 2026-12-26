import { z } from "zod";

export const MAX_AMOUNT_BIRR = 10_000_000;

export const RequestStatusSchema = z.enum([
  "created",
  "submitted",
  "pending_review",
  "verified",
  "manually_confirmed",
  "rejected",
  "expired",
  "cancelled",
]);

export const SubmissionStatusSchema = z.enum([
  "submitted",
  "pending_review",
  "verified",
  "manually_confirmed",
  "rejected",
]);

// Aligns with supabase/migrations/0001_initial_schema.sql transactions.source constraint.
// Legacy browser demo data using "manual_review" is normalized to "manual" on read.
export const TransactionSourceSchema = z.preprocess(
  (value) => (value === "manual_review" ? "manual" : value),
  z.enum(["manual", "receipt", "payment_provider"]),
);

export const PaymentSubmissionSchema = z.object({
  id: z.string().min(1),
  customerName: z.string().min(1).max(80),
  provider: z.string().min(1).max(80),
  transactionReference: z.string().min(1).max(120),
  amountMinor: z.number().int().positive(),
  status: SubmissionStatusSchema,
  createdAt: z.string().datetime({ offset: true }),
  reviewedAt: z.string().datetime({ offset: true }).optional(),
  reviewReason: z.string().max(300).optional(),
});

export const PaymentRequestSchema = z.object({
  id: z.string().min(1),
  publicCode: z.string().min(1).max(64),
  description: z.string().min(1).max(100),
  amountMinor: z.number().int().positive(),
  currency: z.literal("ETB"),
  status: RequestStatusSchema,
  createdAt: z.string().datetime({ offset: true }),
  expiresAt: z.string().datetime({ offset: true }).nullable(),
  submissions: z.array(PaymentSubmissionSchema),
});

export const DemoTransactionSchema = z.object({
  id: z.string().min(1),
  paymentRequestId: z.string().min(1),
  description: z.string().min(1).max(100),
  amountMinor: z.number().int().positive(),
  currency: z.literal("ETB"),
  type: z.literal("income"),
  source: TransactionSourceSchema,
  occurredAt: z.string().datetime({ offset: true }),
});

export const DemoStoreSchema = z.object({
  requests: z.array(PaymentRequestSchema),
  transactions: z.array(DemoTransactionSchema),
});

export type RequestStatus = z.infer<typeof RequestStatusSchema>;
export type SubmissionStatus = z.infer<typeof SubmissionStatusSchema>;
export type TransactionSource = z.infer<typeof TransactionSourceSchema>;
export type PaymentSubmission = z.infer<typeof PaymentSubmissionSchema>;
export type PaymentRequest = z.infer<typeof PaymentRequestSchema>;
export type DemoTransaction = z.infer<typeof DemoTransactionSchema>;
export type DemoStore = z.infer<typeof DemoStoreSchema>;

export const CreateRequestInputSchema = z.object({
  description: z
    .string()
    .trim()
    .min(1, "Add a short description for this request.")
    .max(100, "Description must be 100 characters or fewer."),
  amountBirr: z
    .number({ invalid_type_error: "Enter a valid amount greater than 0 ETB." })
    .finite("Enter a valid amount greater than 0 ETB.")
    .positive("Enter a valid amount greater than 0 ETB.")
    .max(MAX_AMOUNT_BIRR, `Amount must not exceed ${MAX_AMOUNT_BIRR.toLocaleString("en-US")} ETB.`),
  expiresInHours: z
    .number()
    .finite("Select a valid expiry period.")
    .positive("Select a valid expiry period.")
    .max(24 * 365, "Expiry period is too far in the future.")
    .nullable(),
});

export const SubmitPaymentInputSchema = z.object({
  publicCode: z.string().trim().min(1, "This payment request could not be found.").max(64),
  customerName: z
    .string()
    .trim()
    .min(1, "Enter your name.")
    .max(80, "Name must be 80 characters or fewer."),
  provider: z
    .string()
    .trim()
    .min(1, "Select a payment provider.")
    .max(80, "Provider name is too long."),
  transactionReference: z
    .string()
    .trim()
    .min(1, "Enter a transaction reference.")
    .max(120, "Transaction reference must be 120 characters or fewer."),
  amountBirr: z
    .number({ invalid_type_error: "Enter a valid amount greater than 0 ETB." })
    .finite("Enter a valid amount greater than 0 ETB.")
    .positive("Enter a valid amount greater than 0 ETB.")
    .max(MAX_AMOUNT_BIRR, `Amount must not exceed ${MAX_AMOUNT_BIRR.toLocaleString("en-US")} ETB.`),
});

export const ReviewSubmissionInputSchema = z.object({
  submissionId: z.string().trim().min(1, "Submission not found."),
  decision: z.enum(["manually_confirmed", "rejected"]),
  reason: z.string().trim().max(300, "Reason must be 300 characters or fewer.").optional(),
});

export type CreateRequestInput = z.input<typeof CreateRequestInputSchema>;
export type SubmitPaymentInput = z.input<typeof SubmitPaymentInputSchema>;
export type ReviewSubmissionInput = z.input<typeof ReviewSubmissionInputSchema>;

export type DomainResult<T> =
  | { ok: true; store: DemoStore; value: T }
  | { ok: false; message: string };

const TERMINAL_REQUEST_STATUSES: ReadonlySet<RequestStatus> = new Set([
  "verified",
  "manually_confirmed",
  "rejected",
  "cancelled",
]);

const CLOSED_REQUEST_STATUSES: ReadonlySet<RequestStatus> = new Set([
  "verified",
  "manually_confirmed",
  "rejected",
  "expired",
  "cancelled",
]);

export function makeId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}-${Date.now().toString(36)}`;
}

export function birrToMinor(
  amountBirr: number,
): { ok: true; minor: number } | { ok: false; message: string } {
  if (!Number.isFinite(amountBirr) || amountBirr <= 0 || amountBirr > MAX_AMOUNT_BIRR) {
    return {
      ok: false,
      message: `Enter a valid amount between 0.01 and ${MAX_AMOUNT_BIRR.toLocaleString("en-US")} ETB.`,
    };
  }
  const scaled = amountBirr * 100;
  const minor = Math.round(scaled);
  if (Math.abs(scaled - minor) > 1e-6) {
    return { ok: false, message: "Amount may have at most 2 decimal places." };
  }
  if (!Number.isSafeInteger(minor) || minor <= 0) {
    return { ok: false, message: "Enter a valid amount greater than 0 ETB." };
  }
  return { ok: true, minor };
}

export function formatETBMinor(amountMinor: number): string {
  return new Intl.NumberFormat("en-ET", {
    style: "currency",
    currency: "ETB",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amountMinor / 100);
}

export function isRequestExpired(request: PaymentRequest, nowMs: number = Date.now()): boolean {
  if (request.status === "expired") return true;
  if (TERMINAL_REQUEST_STATUSES.has(request.status)) return false;
  if (!request.expiresAt) return false;
  const expiryMs = new Date(request.expiresAt).getTime();
  return Number.isFinite(expiryMs) && expiryMs <= nowMs;
}

export function getEffectiveRequestStatus(
  request: PaymentRequest,
  nowMs: number = Date.now(),
): RequestStatus {
  if (isRequestExpired(request, nowMs)) return "expired";
  return request.status;
}

export function isRequestClosed(request: PaymentRequest, nowMs: number = Date.now()): boolean {
  return CLOSED_REQUEST_STATUSES.has(getEffectiveRequestStatus(request, nowMs));
}

export function hasActiveSubmission(request: PaymentRequest): boolean {
  return request.submissions.some(
    (submission) => submission.status === "pending_review" || submission.status === "submitted",
  );
}

export function parseDemoStore(raw: string): DemoStore | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    const result = DemoStoreSchema.safeParse(parsed);
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

export function createPaymentRequest(
  store: DemoStore,
  input: CreateRequestInput,
  nowMs: number = Date.now(),
): DomainResult<PaymentRequest> {
  const parsed = CreateRequestInputSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message || "Invalid payment request details.",
    };
  }

  const amountResult = birrToMinor(parsed.data.amountBirr);
  if (!amountResult.ok) return amountResult;

  const createdAt = new Date(nowMs);
  const request: PaymentRequest = {
    id: makeId("request"),
    publicCode: `campus-${Math.random().toString(36).slice(2, 7)}`,
    description: parsed.data.description,
    amountMinor: amountResult.minor,
    currency: "ETB",
    status: "created",
    createdAt: createdAt.toISOString(),
    expiresAt: parsed.data.expiresInHours
      ? new Date(nowMs + parsed.data.expiresInHours * 60 * 60 * 1000).toISOString()
      : null,
    submissions: [],
  };

  return {
    ok: true,
    store: { ...store, requests: [request, ...store.requests] },
    value: request,
  };
}

export function submitPaymentReference(
  store: DemoStore,
  input: SubmitPaymentInput,
  nowMs: number = Date.now(),
): DomainResult<PaymentSubmission> {
  const parsed = SubmitPaymentInputSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message || "Complete all fields with a valid amount.",
    };
  }

  const amountResult = birrToMinor(parsed.data.amountBirr);
  if (!amountResult.ok) return amountResult;

  const request = store.requests.find((item) => item.publicCode === parsed.data.publicCode);
  if (!request) {
    return { ok: false, message: "This payment request could not be found." };
  }

  const effectiveStatus = getEffectiveRequestStatus(request, nowMs);
  if (effectiveStatus === "expired") {
    return { ok: false, message: "This payment request has expired." };
  }
  if (CLOSED_REQUEST_STATUSES.has(effectiveStatus)) {
    return { ok: false, message: "This payment request is already closed." };
  }
  if (
    effectiveStatus === "pending_review" ||
    effectiveStatus === "submitted" ||
    hasActiveSubmission(request)
  ) {
    return {
      ok: false,
      message: "This payment request already has a submission awaiting review.",
    };
  }

  const normalizedRef = parsed.data.transactionReference.toLowerCase();
  const duplicate = store.requests.some((item) =>
    item.submissions.some(
      (submission) => submission.transactionReference.trim().toLowerCase() === normalizedRef,
    ),
  );
  if (duplicate) {
    return { ok: false, message: "That transaction reference has already been submitted." };
  }

  const submission: PaymentSubmission = {
    id: makeId("submission"),
    customerName: parsed.data.customerName,
    provider: parsed.data.provider,
    transactionReference: parsed.data.transactionReference,
    amountMinor: amountResult.minor,
    status: "pending_review",
    createdAt: new Date(nowMs).toISOString(),
  };

  const nextStore: DemoStore = {
    ...store,
    requests: store.requests.map((item) =>
      item.id === request.id
        ? { ...item, status: "pending_review", submissions: [submission, ...item.submissions] }
        : item,
    ),
  };

  return { ok: true, store: nextStore, value: submission };
}

export function reviewPaymentSubmission(
  store: DemoStore,
  input: ReviewSubmissionInput,
  nowMs: number = Date.now(),
): DomainResult<PaymentSubmission> {
  const parsed = ReviewSubmissionInputSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message || "Invalid review decision.",
    };
  }

  const { submissionId, decision, reason } = parsed.data;
  const parent = store.requests.find((request) =>
    request.submissions.some((submission) => submission.id === submissionId),
  );
  if (!parent) {
    return { ok: false, message: "Submission not found." };
  }

  const submission = parent.submissions.find((item) => item.id === submissionId);
  if (!submission) {
    return { ok: false, message: "Submission not found." };
  }

  if (submission.status !== "pending_review" && submission.status !== "submitted") {
    return { ok: false, message: "This submission has already been reviewed." };
  }

  if (TERMINAL_REQUEST_STATUSES.has(parent.status)) {
    return { ok: false, message: "This payment request is already closed." };
  }

  if (decision === "manually_confirmed") {
    const existingIncome = store.transactions.some(
      (tx) => tx.paymentRequestId === parent.id && tx.type === "income",
    );
    if (existingIncome) {
      return {
        ok: false,
        message: "An income transaction has already been recorded for this request.",
      };
    }
    if (submission.amountMinor !== parent.amountMinor) {
      return {
        ok: false,
        message: `Submitted amount does not match the request (${formatETBMinor(parent.amountMinor)}). Review the bank record before confirming.`,
      };
    }
  }

  if (decision === "rejected" && !reason) {
    return { ok: false, message: "Add a reason before rejecting this submission." };
  }

  const reviewedAt = new Date(nowMs).toISOString();
  const finalReason = reason || "Manually checked by merchant.";
  let updatedSubmission: PaymentSubmission = submission;

  const updatedRequests = store.requests.map((request) => {
    if (request.id !== parent.id) return request;

    const updatedSubmissions = request.submissions.map((item) => {
      if (item.id === submissionId) {
        updatedSubmission = {
          ...item,
          status: decision,
          reviewedAt,
          reviewReason: finalReason,
        };
        return updatedSubmission;
      }
      // If confirming one submission on legacy data that somehow had multiple active ones,
      // close the others as rejected so no dangling active submission remains.
      if (
        decision === "manually_confirmed" &&
        (item.status === "pending_review" || item.status === "submitted")
      ) {
        return {
          ...item,
          status: "rejected" as const,
          reviewedAt,
          reviewReason: "Another submission was manually confirmed for this request.",
        };
      }
      return item;
    });

    const stillHasActive = updatedSubmissions.some(
      (item) => item.status === "pending_review" || item.status === "submitted",
    );

    const nextStatus: RequestStatus =
      decision === "manually_confirmed"
        ? "manually_confirmed"
        : stillHasActive
          ? "pending_review"
          : "rejected";

    return {
      ...request,
      status: nextStatus,
      submissions: updatedSubmissions,
    };
  });

  const transactions: DemoTransaction[] =
    decision === "manually_confirmed"
      ? [
          {
            id: makeId("transaction"),
            paymentRequestId: parent.id,
            description: parent.description,
            amountMinor: submission.amountMinor,
            currency: "ETB",
            type: "income",
            source: "manual",
            occurredAt: reviewedAt,
          },
          ...store.transactions,
        ]
      : store.transactions;

  return {
    ok: true,
    store: { requests: updatedRequests, transactions },
    value: updatedSubmission,
  };
}

export function calculateRecordedIncomeMinor(store: DemoStore): number {
  const seenRequests = new Set<string>();
  return store.transactions.reduce((total, transaction) => {
    if (transaction.type !== "income") return total;
    if (seenRequests.has(transaction.paymentRequestId)) return total;
    seenRequests.add(transaction.paymentRequestId);
    return total + transaction.amountMinor;
  }, 0);
}

export function countOpenRequests(store: DemoStore, nowMs: number = Date.now()): number {
  return store.requests.filter(
    (request) => getEffectiveRequestStatus(request, nowMs) === "created",
  ).length;
}

export function countAwaitingReview(store: DemoStore): number {
  return store.requests.reduce((count, request) => {
    if (TERMINAL_REQUEST_STATUSES.has(request.status)) return count;
    return (
      count +
      request.submissions.filter(
        (submission) => submission.status === "pending_review" || submission.status === "submitted",
      ).length
    );
  }, 0);
}
