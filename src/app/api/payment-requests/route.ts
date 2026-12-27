import type { NextRequest } from "next/server";
import { makeError } from "@/lib/payments/errors";
import {
  jsonError,
  jsonServiceResult,
  readJsonBody,
  requireAuthenticatedClient,
  searchParamsToObject,
} from "@/lib/payments/http";
import {
  createPaymentRequestForMerchant,
  listPaymentRequestsForMerchant,
} from "@/lib/payments/service";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuthenticatedClient();
    if (!auth.ok) return auth.response;

    const bodyResult = await readJsonBody(request);
    if (!bodyResult.ok) return jsonError(bodyResult.error);

    const result = await createPaymentRequestForMerchant(
      auth.supabase,
      auth.identity,
      bodyResult.data,
    );
    return jsonServiceResult(result, 201);
  } catch {
    return jsonError(
      makeError(500, "INTERNAL_ERROR", "We couldn't create the payment request."),
    );
  }
}

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuthenticatedClient();
    if (!auth.ok) return auth.response;

    const result = await listPaymentRequestsForMerchant(
      auth.supabase,
      auth.identity,
      searchParamsToObject(request.nextUrl.searchParams),
    );
    return jsonServiceResult(result, 200);
  } catch {
    return jsonError(
      makeError(500, "INTERNAL_ERROR", "We couldn't load payment requests."),
    );
  }
}
