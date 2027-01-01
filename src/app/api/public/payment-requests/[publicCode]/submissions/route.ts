import type { NextRequest } from "next/server";
import { makeError } from "@/lib/payments/errors";
import {
  checkRateLimit,
  createPublicSupabaseClient,
  jsonError,
  jsonServiceResult,
  readJsonBody,
} from "@/lib/payments/http";
import { publicSubmissionRateLimiter } from "@/lib/payments/rate-limit";
import { submitPublicPaymentReference } from "@/lib/payments/service";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ publicCode: string }>;
};

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const rateLimit = checkRateLimit(
      request,
      publicSubmissionRateLimiter,
      "public_payment_reference_submit",
    );
    if (rateLimit.blockedResponse) return rateLimit.blockedResponse;

    const bodyResult = await readJsonBody(request);
    if (!bodyResult.ok) return jsonError(bodyResult.error, rateLimit.headers);

    const clientResult = await createPublicSupabaseClient();
    if (!clientResult.ok) return clientResult.response;

    const { publicCode } = await context.params;
    const idempotencyKey = request.headers.get("idempotency-key");
    const result = await submitPublicPaymentReference(
      clientResult.supabase,
      publicCode,
      bodyResult.data,
      idempotencyKey,
    );
    return jsonServiceResult(result, 201, rateLimit.headers);
  } catch {
    return jsonError(
      makeError(500, "INTERNAL_ERROR", "We couldn't submit your payment reference."),
    );
  }
}
