import type { NextRequest } from "next/server";
import { makeError } from "@/lib/payments/errors";
import {
  createStorageAdminClient,
  jsonError,
  jsonServiceResult,
  requireAuthenticatedClient,
} from "@/lib/payments/http";
import { createSlidingWindowRateLimiter } from "@/lib/payments/rate-limit";
import { isAiExtractorConfigured } from "@/lib/receipts/extractor";
import { extractReceiptSuggestionForMerchant } from "@/lib/receipts/service";

export const dynamic = "force-dynamic";

const receiptExtractionRateLimiter = createSlidingWindowRateLimiter({
  maxRequests: 10,
  windowMs: 60_000,
});

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function POST(_request: NextRequest, context: RouteContext) {
  try {
    const auth = await requireAuthenticatedClient();
    if (!auth.ok) return auth.response;

    const decision = receiptExtractionRateLimiter.check(`receipt_extract:${auth.identity.userId}`);
    const rateHeaders: Record<string, string> = {
      "X-RateLimit-Limit": String(decision.limit),
      "X-RateLimit-Remaining": String(decision.remaining),
      "X-RateLimit-Reset": String(Math.ceil(decision.resetAtMs / 1000)),
    };
    if (!decision.allowed) {
      return jsonError(
        makeError(
          429,
          "RATE_LIMITED",
          "Too many extraction requests. Please wait a moment and try again.",
          decision.retryAfterSeconds,
        ),
        rateHeaders,
      );
    }

    if (!isAiExtractorConfigured()) {
      return jsonError(
        makeError(
          503,
          "SERVICE_UNAVAILABLE",
          "AI extraction is not configured; enter receipt details manually.",
        ),
        rateHeaders,
      );
    }

    const storageResult = createStorageAdminClient();
    if (!storageResult.ok) return storageResult.response;

    const { id } = await context.params;
    const result = await extractReceiptSuggestionForMerchant(
      auth.supabase,
      storageResult.supabase,
      auth.identity,
      id,
    );
    return jsonServiceResult(result, 200, rateHeaders);
  } catch {
    return jsonError(
      makeError(
        500,
        "INTERNAL_ERROR",
        "Automatic extraction failed; enter receipt details manually.",
      ),
    );
  }
}
