import { z } from "zod";
import {
  ALLOWED_EVIDENCE_CONTENT_TYPES,
  amountMinorSchema,
  createEvidenceUploadUrlSchema,
  currencySchema,
  DEFAULT_PAGE_SIZE,
  EVIDENCE_CONTENT_TYPE_EXTENSIONS,
  firstValidationMessage,
  MAX_EVIDENCE_FILE_SIZE_BYTES,
  MAX_PAGE,
  MAX_PAGE_SIZE,
  SIGNED_EVIDENCE_VIEW_EXPIRES_SECONDS,
  type AllowedEvidenceContentType,
} from "../payments/validation";

export const RECEIPT_UPLOADS_BUCKET = "receipt-uploads";
export const MAX_RECEIPT_FILE_SIZE_BYTES = MAX_EVIDENCE_FILE_SIZE_BYTES;
export const MAX_MERCHANT_LABEL_LENGTH = 160;
export const SIGNED_RECEIPT_VIEW_EXPIRES_SECONDS = SIGNED_EVIDENCE_VIEW_EXPIRES_SECONDS;
export const ALLOWED_RECEIPT_CONTENT_TYPES = ALLOWED_EVIDENCE_CONTENT_TYPES;
export const RECEIPT_CONTENT_TYPE_EXTENSIONS = EVIDENCE_CONTENT_TYPE_EXTENSIONS;

export type AllowedReceiptContentType = AllowedEvidenceContentType;

export const receiptExtractionStatusSchema = z.enum([
  "not_started",
  "processing",
  "needs_review",
  "confirmed",
  "failed",
]);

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

export const receiptDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Receipt date must use YYYY-MM-DD format.")
  .refine((value) => {
    const [year, month, day] = value.split("-").map(Number);
    const dt = new Date(Date.UTC(year, month - 1, day));
    return (
      dt.getUTCFullYear() === year &&
      dt.getUTCMonth() === month - 1 &&
      dt.getUTCDate() === day
    );
  }, "Enter a valid calendar date.");

const merchantLabelSchema = z.preprocess(
  emptyToNull,
  z
    .string()
    .max(
      MAX_MERCHANT_LABEL_LENGTH,
      `Merchant label must be ${MAX_MERCHANT_LABEL_LENGTH} characters or fewer.`,
    )
    .nullable(),
);

const receiptFieldsObject = {
  merchantLabel: merchantLabelSchema.default(null),
  receiptDate: z.preprocess(emptyToNull, receiptDateSchema.nullable()).default(null),
  totalMinor: z.preprocess(
    (value) => (value === undefined || value === null ? null : value),
    amountMinorSchema.nullable(),
  ).default(null),
  currency: z.preprocess(emptyToNull, currencySchema.nullable()).default(null),
};

export const createReceiptSchema = createEvidenceUploadUrlSchema
  .extend(receiptFieldsObject)
  .strict()
  .superRefine((value, ctx) => {
    if (value.totalMinor !== null && !value.currency) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["currency"],
        message: "Currency is required when total amount is provided.",
      });
    }
  });

export const confirmReceiptFieldsSchema = z
  .object(receiptFieldsObject)
  .strict()
  .superRefine((value, ctx) => {
    if (value.totalMinor !== null && !value.currency) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["currency"],
        message: "Currency is required when total amount is provided.",
      });
    }
  });

const pageSchema = z.preprocess(
  parseStrictPositiveInt,
  z
    .number({ invalid_type_error: "page must be a positive integer." })
    .int("page must be a positive integer.")
    .min(1, "page must be at least 1.")
    .max(MAX_PAGE, `page must be ${MAX_PAGE} or fewer.`)
    .default(1),
);

const pageSizeSchema = z.preprocess(
  parseStrictPositiveInt,
  z
    .number({ invalid_type_error: "pageSize must be a positive integer." })
    .int("pageSize must be a positive integer.")
    .min(1, "pageSize must be at least 1.")
    .max(MAX_PAGE_SIZE, `pageSize must be ${MAX_PAGE_SIZE} or fewer.`)
    .default(DEFAULT_PAGE_SIZE),
);

export const listReceiptsQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    extractionStatus: z.preprocess(emptyToUndefined, receiptExtractionStatusSchema.optional()),
  })
  .strict();

export type CreateReceiptInput = z.infer<typeof createReceiptSchema>;
export type ConfirmReceiptFieldsInput = z.infer<typeof confirmReceiptFieldsSchema>;
export type ListReceiptsQuery = z.infer<typeof listReceiptsQuerySchema>;

export { firstValidationMessage };
