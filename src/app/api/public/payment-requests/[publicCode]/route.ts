import type { NextRequest } from "next/server";
import { makeError } from "@/lib/payments/errors";
import {
  checkRateLimit,
  createPublicSupabaseClient,
  jsonError,
  jsonServiceResult,
} from "@/lib/payments/http";
import { publicLookupRateLimiter } from "@/lib/payments/rate-limit";
import { getPublicPaymentRequest } from "@/lib/payments/service";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ publicCode: string }>;
};

export async function GET(request: NextRequest, context: RouteContext) {
  try {
    const rateLimit = checkRateLimit(
      request,
      publicLookupRateLimiter,
      "public_payment_request_lookup",
    );
    if (rateLimit.blockedResponse) return rateLimit.blockedResponse;

    const clientResult = await createPublicSupabaseClient();
    if (!clientResult.ok) return clientResult.response;

    const { publicCode } = await context.params;
    const result = await getPublicPaymentRequest(clientResult.supabase, publicCode);
    return jsonServiceResult(result, 200, rateLimit.headers);
  } catch {
    return jsonError(
      makeError(500, "INTERNAL_ERROR", "We couldn't load this payment request."),
    );
  }
}
