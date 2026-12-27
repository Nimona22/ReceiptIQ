import type { NextRequest } from "next/server";
import { makeError } from "@/lib/payments/errors";
import {
  jsonError,
  jsonServiceResult,
  readJsonBody,
  requireAuthenticatedClient,
} from "@/lib/payments/http";
import { reviewPaymentSubmissionForMerchant } from "@/lib/payments/service";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const auth = await requireAuthenticatedClient();
    if (!auth.ok) return auth.response;

    const bodyResult = await readJsonBody(request);
    if (!bodyResult.ok) return jsonError(bodyResult.error);

    const { id } = await context.params;
    const result = await reviewPaymentSubmissionForMerchant(
      auth.supabase,
      auth.identity,
      id,
      bodyResult.data,
    );
    return jsonServiceResult(result, 200);
  } catch {
    return jsonError(
      makeError(500, "INTERNAL_ERROR", "We couldn't record your review decision."),
    );
  }
}
