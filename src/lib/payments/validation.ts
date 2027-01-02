import { z } from "zod";

export const DEFAULT_CURRENCY = "ETB";
export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;
export const MAX_PAGE = 10_000;

export const MAX_DESCRIPTION_LENGTH = 200;
export const MAX_PROVIDER_NAME_LENGTH = 80;
export const MAX_TRANSACTION_REFERENCE_LENGTH = 120;
export const MAX_EVIDENCE_PATH_LENGTH = 512;
export const MAX_REVIEW_REASON_LENGTH = 300;
export const MAX_PUBLIC_CODE_LENGTH = 64;
export const MAX_CATEGORY_LENGTH = 80;
export const MAX_SEARCH_QUERY_LENGTH = 100;
export const MAX_IDEMPOTENCY_KEY_LENGTH = 128;

export const PAYMENT_EVIDENCE_BUCKET = "payment-evidence";
export const MAX_EVIDENCE_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MiB (5,242,880 bytes)
export const SIGNED_EVIDENCE_VIEW_EXPIRES_SECONDS = 60;

export const ALLOWED_EVIDENCE_CONTENT_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
] as const;

export const EVIDENCE_CONTENT_TYPE_EXTENSIONS: Record<
  (typeof ALLOWED_EVIDENCE_CONTENT_TYPES)[number],
  string
> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

export const paymentRequestStatusSchema = z.enum([
  "created",
  "submitted",
  "pending_review",
  "verified",
  "manually_confirmed",
  "rejected",
  "expired",
  "cancelled",
]);

export const paymentSubmissionStatusSchema = z.enum([
  "submitted",
  "pending_review",
  "verified",
  "manually_confirmed",
  "rejected",
]);

export const transactionTypeSchema = z.enum(["income", "expense"]);
export const transactionSourceSchema = z.enum(["manual", "receipt", "payment_provider"]);

export const uuidSchema = z
  .string({ error: "A valid UUID is required." })
  .trim()
  .uuid("Enter a valid identifier.");

export const publicCodeSchema = z
  .string({ error: "Payment request code is required." })
  .trim()
  .min(1, "Payment request code is required.")
  .max(
    MAX_PUBLIC_CODE_LENGTH,
    `Payment request code must be ${MAX_PUBLIC_CODE_LENGTH} characters or fewer.`,
  )
  .regex(/^[A-Za-z0-9_-]+$/, "Invalid payment request code.");

export const currencySchema = z
  .string({
    error: (issue) =>
      issue.input === undefined
        ? "Currency code is required."
        : "Currency must be a 3-letter uppercase ISO code.",
  })
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, "Currency must be a 3-letter uppercase ISO code.");

export const amountMinorSchema = z
  .number({
    error: (issue) =>
      issue.input === undefined
        ? "Amount in minor units is required."
        : "Amount must be a positive integer in minor units.",
  })
  .int("Amount must be an integer in minor units.")
  .safe("Amount exceeds the safe integer range.")
  .positive("Amount must be greater than zero.");

function emptyToNull(value: unknown): unknown {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

function emptyToUndefined(value: unknown): unknown {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}

function parseStrictPositiveInt(value: unknown): unknown {
  if (value === undefined || value === null) return undefined;
  if (typeof value === "number") return value;
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  if (trimmed === "") return undefined;
  if (!/^\d+$/.test(trimmed)) return NaN;
  return Number(trimmed);
}

export const evidenceObjectPathSchema = z.preprocess(
  emptyToNull,
  z
    .string()
    .max(
      MAX_EVIDENCE_PATH_LENGTH,
      `Evidence path must be ${MAX_EVIDENCE_PATH_LENGTH} characters or fewer.`,
    )
    .regex(
      /^requests\/[A-Za-z0-9_-]{1,64}\/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\.(jpg|png|webp|pdf)$/,
      "Invalid evidence object path.",
    )
    .nullable(),
);

export function evidenceObjectPathBelongsToRequest(path: string, publicCode: string): boolean {
  const parsed = evidenceObjectPathSchema.safeParse(path);
  return parsed.success && parsed.data === path && path.split("/")[1] === publicCode;
}

export const evidenceContentTypeSchema = z.enum(ALLOWED_EVIDENCE_CONTENT_TYPES, {
  error: "Only JPEG, PNG, WebP images and PDF files are allowed.",
});

export const createEvidenceUploadUrlSchema = z
  .object({
    contentType: z.preprocess(
      (value) => (typeof value === "string" ? value.trim().toLowerCase() : value),
      evidenceContentTypeSchema,
    ),
    fileSizeBytes: z
      .number({
        error: (issue) =>
          issue.input === undefined
            ? "File size in bytes is required."
            : "File size must be a positive integer in bytes.",
      })
      .int("File size must be an integer in bytes.")
      .safe("File size exceeds the safe integer range.")
      .positive("File size must be greater than zero.")
      .max(
        MAX_EVIDENCE_FILE_SIZE_BYTES,
        "Evidence file must be 5 MB (5,242,880 bytes) or smaller.",
      ),
  })
  .strict();

export const idempotencyKeySchema = z
  .string({ error: "Invalid Idempotency-Key header." })
  .trim()
  .min(1, "Idempotency-Key header cannot be empty.")
  .max(
    MAX_IDEMPOTENCY_KEY_LENGTH,
    `Idempotency-Key must be ${MAX_IDEMPOTENCY_KEY_LENGTH} characters or fewer.`,
  )
  .regex(/^[A-Za-z0-9._:-]+$/, "Invalid Idempotency-Key header.");

export const isoDateTimeSchema = z.string().trim().datetime({
  offset: true,
  message: "Timestamp must be an ISO-8601 date-time string with offset.",
});

export const createPaymentRequestSchema = z
  .object({
    description: z
      .string({ error: "Description is required." })
      .trim()
      .min(1, "Add a short description for this payment request.")
      .max(
        MAX_DESCRIPTION_LENGTH,
        `Description must be ${MAX_DESCRIPTION_LENGTH} characters or fewer.`,
      ),
    amountMinor: amountMinorSchema,
    currency: currencySchema.default(DEFAULT_CURRENCY),
    expiresAt: z.preprocess(emptyToNull, isoDateTimeSchema.nullable()).default(null),
  })
  .strict();

export const submitPaymentReferenceSchema = z
  .object({
    providerName: z
      .string({ error: "Provider name is required." })
      .trim()
      .min(1, "Provider name is required.")
      .max(
        MAX_PROVIDER_NAME_LENGTH,
        `Provider name must be ${MAX_PROVIDER_NAME_LENGTH} characters or fewer.`,
      ),
    transactionReference: z
      .string({ error: "Transaction reference is required." })
      .trim()
      .min(1, "Transaction reference is required.")
      .max(
        MAX_TRANSACTION_REFERENCE_LENGTH,
        `Transaction reference must be ${MAX_TRANSACTION_REFERENCE_LENGTH} characters or fewer.`,
      ),
    submittedAmountMinor: amountMinorSchema,
    currency: z.preprocess(emptyToNull, currencySchema.nullable()).default(null),
    evidenceObjectPath: evidenceObjectPathSchema.default(null),
  })
  .strict();

export const reviewSubmissionSchema = z
  .object({
    decision: z.enum(["manually_confirmed", "rejected"], {
      error:
        'Only "manually_confirmed" or "rejected" are allowed. "verified" is reserved for payment-provider confirmation.',
    }),
    reason: z
      .preprocess(
        emptyToNull,
        z
          .string()
          .max(
            MAX_REVIEW_REASON_LENGTH,
            `Review reason must be ${MAX_REVIEW_REASON_LENGTH} characters or fewer.`,
          )
          .nullable(),
      )
      .default(null),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.decision === "rejected" && !value.reason) {
      ctx.addIssue({
        code: "custom",
        path: ["reason"],
        message: "A rejection reason is required.",
      });
    }
  });

const pageSchema = z.preprocess(
  parseStrictPositiveInt,
  z
    .number({ error: "page must be a positive integer." })
    .int("page must be a positive integer.")
    .min(1, "page must be at least 1.")
    .max(MAX_PAGE, `page must be ${MAX_PAGE} or fewer.`)
    .default(1),
);

const pageSizeSchema = z.preprocess(
  parseStrictPositiveInt,
  z
    .number({ error: "pageSize must be a positive integer." })
    .int("pageSize must be a positive integer.")
    .min(1, "pageSize must be at least 1.")
    .max(MAX_PAGE_SIZE, `pageSize must be ${MAX_PAGE_SIZE} or fewer.`)
    .default(DEFAULT_PAGE_SIZE),
);

export const listPaymentRequestsQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    status: z.preprocess(emptyToUndefined, paymentRequestStatusSchema.optional()),
  })
  .strict();

export const listPaymentSubmissionsQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    status: z.preprocess(emptyToUndefined, paymentSubmissionStatusSchema.optional()),
  })
  .strict();

export const listTransactionsQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    type: z.preprocess(emptyToUndefined, transactionTypeSchema.optional()),
    source: z.preprocess(emptyToUndefined, transactionSourceSchema.optional()),
    currency: z.preprocess(emptyToUndefined, currencySchema.optional()),
    category: z.preprocess(
      emptyToUndefined,
      z
        .string()
        .max(MAX_CATEGORY_LENGTH, `category must be ${MAX_CATEGORY_LENGTH} characters or fewer.`)
        .optional(),
    ),
    q: z.preprocess(
      emptyToUndefined,
      z
        .string()
        .max(MAX_SEARCH_QUERY_LENGTH, `q must be ${MAX_SEARCH_QUERY_LENGTH} characters or fewer.`)
        .optional(),
    ),
    from: z.preprocess(emptyToUndefined, isoDateTimeSchema.optional()),
    to: z.preprocess(emptyToUndefined, isoDateTimeSchema.optional()),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.from && value.to && Date.parse(value.from) > Date.parse(value.to)) {
      ctx.addIssue({
        code: "custom",
        path: ["from"],
        message: "'from' timestamp must be before or equal to 'to'.",
      });
    }
  });

export const reportsSummaryQuerySchema = z
  .object({
    currency: z.preprocess(emptyToUndefined, currencySchema.optional()),
    from: z.preprocess(emptyToUndefined, isoDateTimeSchema.optional()),
    to: z.preprocess(emptyToUndefined, isoDateTimeSchema.optional()),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.from && value.to && Date.parse(value.from) > Date.parse(value.to)) {
      ctx.addIssue({
        code: "custom",
        path: ["from"],
        message: "'from' timestamp must be before or equal to 'to'.",
      });
    }
  });

export const createManualTransactionSchema = z
  .object({
    transactionType: transactionTypeSchema,
    description: z
      .string({ error: "Description is required." })
      .trim()
      .min(1, "Add a description for this transaction.")
      .max(
        MAX_DESCRIPTION_LENGTH,
        `Description must be ${MAX_DESCRIPTION_LENGTH} characters or fewer.`,
      ),
    amountMinor: amountMinorSchema,
    currency: currencySchema.default(DEFAULT_CURRENCY),
    category: z
      .preprocess(
        emptyToNull,
        z
          .string()
          .max(MAX_CATEGORY_LENGTH, `Category must be ${MAX_CATEGORY_LENGTH} characters or fewer.`)
          .nullable(),
      )
      .default(null),
    occurredAt: z.preprocess(emptyToNull, isoDateTimeSchema.nullable()).default(null),
  })
  .strict();

export type CreateManualTransactionInput = z.infer<typeof createManualTransactionSchema>;
export type AllowedEvidenceContentType = (typeof ALLOWED_EVIDENCE_CONTENT_TYPES)[number];
export type CreateEvidenceUploadUrlInput = z.infer<typeof createEvidenceUploadUrlSchema>;
export type IdempotencyKey = z.infer<typeof idempotencyKeySchema>;
export type CreatePaymentRequestInput = z.infer<typeof createPaymentRequestSchema>;
export type SubmitPaymentReferenceInput = z.infer<typeof submitPaymentReferenceSchema>;
export type ReviewSubmissionInput = z.infer<typeof reviewSubmissionSchema>;
export type ListPaymentRequestsQuery = z.infer<typeof listPaymentRequestsQuerySchema>;
export type ListPaymentSubmissionsQuery = z.infer<typeof listPaymentSubmissionsQuerySchema>;
export type ListTransactionsQuery = z.infer<typeof listTransactionsQuerySchema>;
export type ReportsSummaryQuery = z.infer<typeof reportsSummaryQuerySchema>;

export function firstValidationMessage(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Invalid request input.";
}
