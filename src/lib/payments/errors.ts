export type ApiErrorCode =
  | "BAD_REQUEST"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "UNPROCESSABLE_ENTITY"
  | "RATE_LIMITED"
  | "SERVICE_UNAVAILABLE"
  | "INTERNAL_ERROR";

export type ServiceError = {
  status: 400 | 401 | 403 | 404 | 409 | 422 | 429 | 500 | 503;
  code: ApiErrorCode;
  message: string;
  retryAfterSeconds?: number;
};

export type ServiceResult<T> = { ok: true; data: T } | { ok: false; error: ServiceError };

export type DbErrorLike =
  | {
      code?: string | null;
      message?: string | null;
    }
  | null
  | undefined;

export type WorkflowContext = "submission" | "review" | "public_lookup" | "transaction" | "receipt";

export function makeError(
  status: ServiceError["status"],
  code: ApiErrorCode,
  message: string,
  retryAfterSeconds?: number,
): ServiceError {
  return retryAfterSeconds === undefined
    ? { status, code, message }
    : { status, code, message, retryAfterSeconds };
}

export function fail<T>(
  status: ServiceError["status"],
  code: ApiErrorCode,
  message: string,
  retryAfterSeconds?: number,
): ServiceResult<T> {
  return { ok: false, error: makeError(status, code, message, retryAfterSeconds) };
}

const SAFE_VALIDATION_PATTERNS: ReadonlyArray<{ match: RegExp; message: string }> = [
  { match: /valid public code/i, message: "Enter a valid payment request code." },
  { match: /provider name is required/i, message: "Provider name is required." },
  { match: /provider name is too long/i, message: "Provider name must be 80 characters or fewer." },
  { match: /transaction reference is required/i, message: "Transaction reference is required." },
  {
    match: /transaction reference is too long/i,
    message: "Transaction reference must be 120 characters or fewer.",
  },
  {
    match: /submitted amount must be greater than zero/i,
    message: "Submitted amount must be greater than zero.",
  },
  { match: /invalid evidence object path/i, message: "Invalid evidence object path." },
  { match: /invalid idempotency key/i, message: "Invalid Idempotency-Key header." },
  {
    match: /idempotency key is too long/i,
    message: "Idempotency-Key must be 128 characters or fewer.",
  },
  { match: /payment request has expired/i, message: "This payment request has expired." },
  {
    match: /submitted currency does not match/i,
    message: "Submitted currency does not match the payment request.",
  },
  {
    match: /submitted amount does not match/i,
    message: "Submitted amount does not match the payment request.",
  },
  {
    match: /only manually_confirmed or rejected are allowed/i,
    message:
      'Only "manually_confirmed" or "rejected" decisions are allowed; "verified" is reserved for payment-provider confirmation.',
  },
  { match: /rejection reason is required/i, message: "A rejection reason is required." },
  {
    match: /review reason must be 300 characters/i,
    message: "Review reason must be 300 characters or fewer.",
  },
  { match: /submission id is required/i, message: "A valid submission ID is required." },
  {
    match: /transaction type must be income or expense/i,
    message: 'Transaction type must be "income" or "expense".',
  },
  { match: /description is required/i, message: "Description is required." },
  {
    match: /description must be 200 characters/i,
    message: "Description must be 200 characters or fewer.",
  },
  { match: /amount must be greater than zero/i, message: "Amount must be greater than zero." },
  {
    match: /currency must be a 3-letter/i,
    message: "Currency must be a 3-letter uppercase ISO code.",
  },
  {
    match: /currency is required when total/i,
    message: "Currency is required when a total amount is provided.",
  },
  {
    match: /category must be 80 characters/i,
    message: "Category must be 80 characters or fewer.",
  },
  { match: /receipt id is required/i, message: "A valid receipt ID is required." },
  {
    match: /merchant label must be 160 characters/i,
    message: "Merchant label must be 160 characters or fewer.",
  },
  {
    match: /total amount must be greater than zero/i,
    message: "Total amount must be greater than zero.",
  },
  {
    match: /extraction status must be needs_review or failed/i,
    message: 'Extraction status must be "needs_review" or "failed".',
  },
  {
    match: /settlement state must be settled/i,
    message: 'Only "settled" events can verify a payment.',
  },
  {
    match: /provider amount does not match/i,
    message: "Provider amount does not match the payment request.",
  },
  {
    match: /provider currency does not match/i,
    message: "Provider currency does not match the payment request.",
  },
  {
    match: /provider event id is required/i,
    message: "A valid provider event ID is required.",
  },
  {
    match: /valid sha-256 payload hash/i,
    message: "A valid payload hash is required.",
  },
];

const SAFE_CONFLICT_PATTERNS: ReadonlyArray<{ match: RegExp; message: string }> = [
  {
    match: /already has a submission awaiting review/i,
    message: "This payment request already has a submission awaiting review.",
  },
  { match: /payment request is closed/i, message: "This payment request is already closed." },
  {
    match: /submission has already been reviewed/i,
    message: "This submission has already been reviewed.",
  },
  {
    match: /payment request is not open for review/i,
    message: "This payment request is not open for review.",
  },
  {
    match: /already been confirmed/i,
    message: "This receipt has already been confirmed.",
  },
  {
    match: /different payload/i,
    message: "This webhook event ID was already processed with a different payload.",
  },
  {
    match: /not open for provider verification/i,
    message: "This payment is not open for provider verification.",
  },
];

function matchSafeMessage(
  rawMessage: string | null | undefined,
  patterns: ReadonlyArray<{ match: RegExp; message: string }>,
  fallback: string,
): string {
  if (!rawMessage) return fallback;
  for (const entry of patterns) {
    if (entry.match.test(rawMessage)) {
      return entry.message;
    }
  }
  return fallback;
}

/**
 * Map PostgreSQL / PostgREST errors from financial workflow RPCs to safe,
 * consistent HTTP error contracts without leaking raw database details.
 */
export function mapWorkflowRpcError(error: DbErrorLike, context: WorkflowContext): ServiceError {
  const code = error?.code ?? null;
  const rawMessage = error?.message ?? "";

  if (code === "23505") {
    return makeError(409, "CONFLICT", "That transaction reference has already been submitted.");
  }

  if (code === "55000") {
    return makeError(
      409,
      "CONFLICT",
      matchSafeMessage(
        rawMessage,
        SAFE_CONFLICT_PATTERNS,
        "This action conflicts with the current payment status.",
      ),
    );
  }

  if (code === "P0002") {
    const notFoundMessage =
      context === "review"
        ? "Payment submission not found."
        : context === "receipt"
          ? "Receipt not found."
          : context === "transaction"
            ? "Transaction not found."
            : "Payment request not found.";
    return makeError(404, "NOT_FOUND", notFoundMessage);
  }

  if (code === "22023" || code === "22P02") {
    return makeError(
      400,
      "BAD_REQUEST",
      matchSafeMessage(rawMessage, SAFE_VALIDATION_PATTERNS, "Invalid request input."),
    );
  }

  if (code === "28000") {
    return makeError(401, "UNAUTHORIZED", "Authentication is required.");
  }

  if (code === "42501") {
    return makeError(403, "FORBIDDEN", "You are not authorized to perform this action.");
  }

  return makeError(
    500,
    "INTERNAL_ERROR",
    "We couldn't complete this request right now. Please try again.",
  );
}

export function mapDatabaseQueryError(error: DbErrorLike, fallbackMessage: string): ServiceError {
  const code = error?.code ?? null;

  if (code === "23505") {
    return makeError(409, "CONFLICT", "A conflicting record already exists.");
  }
  if (code === "22P02" || code === "22023" || code === "23514") {
    return makeError(400, "BAD_REQUEST", "Invalid request input.");
  }
  if (code === "28000") {
    return makeError(401, "UNAUTHORIZED", "Authentication is required.");
  }
  if (code === "42501") {
    return makeError(403, "FORBIDDEN", "You are not authorized to access this resource.");
  }
  if (code === "P0002") {
    return makeError(404, "NOT_FOUND", "The requested record was not found.");
  }

  return makeError(500, "INTERNAL_ERROR", fallbackMessage);
}
