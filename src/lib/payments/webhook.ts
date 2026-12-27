import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "../supabase/database.types";
import { fail, mapWorkflowRpcError, type ServiceResult } from "./errors";
import {
  amountMinorSchema,
  currencySchema,
  firstValidationMessage,
  MAX_TRANSACTION_REFERENCE_LENGTH,
  uuidSchema,
} from "./validation";

/**
 * Server-only sandbox payment-provider webhook verification helpers.
 *
 * No live bank or mobile-money API is connected yet. Only the explicitly
 * allowed "sandbox" provider is accepted, and signatures are verified via
 * HMAC-SHA256 over the raw request body using `crypto.timingSafeEqual`.
 *
 * NEVER import this module from Client Components or prefix
 * PAYMENT_PROVIDER_WEBHOOK_SECRET with NEXT_PUBLIC_.
 */

export const SUPPORTED_WEBHOOK_PROVIDERS = ["sandbox"] as const;
export type SupportedWebhookProvider = (typeof SUPPORTED_WEBHOOK_PROVIDERS)[number];

export const WEBHOOK_SIGNATURE_HEADER = "x-receiptiq-signature";
export const MAX_EVENT_ID_LENGTH = 160;

const SUPPORTED_PROVIDER_SET = new Set<string>(SUPPORTED_WEBHOOK_PROVIDERS);

function assertServerRuntime() {
  if ("window" in globalThis && typeof (globalThis as { window?: unknown }).window !== "undefined") {
    throw new Error("Webhook verification helpers can only be used on the server.");
  }
}

function emptyToNull(value: unknown): unknown {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

export const providerWebhookPayloadSchema = z
  .object({
    eventId: z
      .string({ required_error: "eventId is required." })
      .trim()
      .min(1, "eventId is required.")
      .max(MAX_EVENT_ID_LENGTH, `eventId must be ${MAX_EVENT_ID_LENGTH} characters or fewer.`),
    submissionId: uuidSchema,
    amountMinor: amountMinorSchema,
    currency: currencySchema,
    settlementState: z.enum(["pending", "settled", "failed", "reversed"], {
      errorMap: () => ({
        message: 'settlementState must be "pending", "settled", "failed", or "reversed".',
      }),
    }),
    providerReference: z
      .preprocess(
        emptyToNull,
        z
          .string()
          .max(
            MAX_TRANSACTION_REFERENCE_LENGTH,
            `providerReference must be ${MAX_TRANSACTION_REFERENCE_LENGTH} characters or fewer.`,
          )
          .nullable(),
      )
      .default(null),
  })
  .strict();

export type ProviderWebhookPayload = z.infer<typeof providerWebhookPayloadSchema>;

export type WebhookVerificationResponseDTO = {
  provider: SupportedWebhookProvider;
  sandbox: true;
  submissionId: string;
  status: string;
  requestStatus: string;
  transactionId: string | null;
  eventId: string;
  idempotentReplay: boolean;
  message: string;
};

export type WebhookRpcClient = Pick<SupabaseClient<Database>, "rpc">;

export function getWebhookSecret(): string | null {
  assertServerRuntime();
  const secret = process.env.PAYMENT_PROVIDER_WEBHOOK_SECRET?.trim();
  return secret || null;
}

export function isSupportedWebhookProvider(
  rawProvider: string,
): rawProvider is SupportedWebhookProvider {
  return SUPPORTED_PROVIDER_SET.has(rawProvider.trim().toLowerCase());
}

export function computeWebhookSignature(rawBody: string, secret: string): string {
  return createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
}

export function computePayloadHash(rawBody: string): string {
  return createHash("sha256").update(rawBody, "utf8").digest("hex");
}

/**
 * Constant-time HMAC-SHA256 verification over the exact raw request body.
 * Accepts either `<64-hex>` or `sha256=<64-hex>`.
 */
export function verifyWebhookSignature(
  rawBody: string,
  signatureHeader: string | null | undefined,
  secret: string | null | undefined,
): boolean {
  if (!secret || !signatureHeader) return false;
  const trimmed = signatureHeader.trim();
  const hex = trimmed.toLowerCase().startsWith("sha256=")
    ? trimmed.slice("sha256=".length).trim()
    : trimmed;

  if (!/^[0-9a-f]{64}$/i.test(hex)) {
    return false;
  }

  const expectedHex = computeWebhookSignature(rawBody, secret);
  const expectedBuf = Buffer.from(expectedHex, "hex");
  const providedBuf = Buffer.from(hex.toLowerCase(), "hex");

  if (expectedBuf.length !== providedBuf.length) {
    return false;
  }

  return timingSafeEqual(expectedBuf, providedBuf);
}

export async function processProviderWebhook(
  adminClient: WebhookRpcClient,
  params: {
    provider: string;
    rawBody: string;
    signatureHeader: string | null;
    secret: string | null;
  },
): Promise<ServiceResult<WebhookVerificationResponseDTO>> {
  const normalizedProvider = params.provider.trim().toLowerCase();
  if (!isSupportedWebhookProvider(normalizedProvider)) {
    return fail(
      404,
      "NOT_FOUND",
      "Unsupported payment provider webhook. Only the sandbox provider is enabled.",
    );
  }

  if (!params.secret) {
    return fail(
      503,
      "SERVICE_UNAVAILABLE",
      "Webhook verification secret is not configured.",
    );
  }

  if (!verifyWebhookSignature(params.rawBody, params.signatureHeader, params.secret)) {
    return fail(401, "UNAUTHORIZED", "Invalid or missing webhook signature.");
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(params.rawBody);
  } catch {
    return fail(400, "BAD_REQUEST", "Webhook payload must be valid JSON.");
  }

  const parsedPayload = providerWebhookPayloadSchema.safeParse(parsedJson);
  if (!parsedPayload.success) {
    return fail(422, "UNPROCESSABLE_ENTITY", firstValidationMessage(parsedPayload.error));
  }

  const payloadHash = computePayloadHash(params.rawBody);
  const payload = parsedPayload.data;

  const { data, error } = await adminClient.rpc("verify_payment_submission_from_provider", {
    p_provider_name: normalizedProvider,
    p_provider_event_id: payload.eventId,
    p_submission_id: payload.submissionId,
    p_amount_minor: payload.amountMinor,
    p_currency: payload.currency,
    p_settlement_state: payload.settlementState,
    p_provider_reference: payload.providerReference,
    p_payload_hash: payloadHash,
  });

  if (error) {
    const mapped = mapWorkflowRpcError(error, "review");
    // Return 422 for settlement/amount/currency mismatch errors on signed payloads.
    if (error.code === "22023") {
      return fail(422, "UNPROCESSABLE_ENTITY", mapped.message);
    }
    return { ok: false, error: mapped };
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (!row) {
    return fail(500, "INTERNAL_ERROR", "We couldn't process this webhook event.");
  }

  return {
    ok: true,
    data: {
      provider: normalizedProvider,
      sandbox: true,
      submissionId: row.submission_id,
      status: row.status,
      requestStatus: row.request_status,
      transactionId: row.transaction_id,
      eventId: row.event_id,
      idempotentReplay: row.idempotent_replay,
      message: row.message,
    },
  };
}
