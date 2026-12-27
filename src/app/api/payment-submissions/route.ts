import type { NextRequest } from "next/server";
import { makeError } from "@/lib/payments/errors";
import {
  jsonError,
  jsonServiceResult,
  requireAuthenticatedClient,
  searchParamsToObject,
} from "@/lib/payments/http";
import { listPaymentSubmissionsForMerchant } from "@/lib/payments/service";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuthenticatedClient();
    if (!auth.ok) return auth.response;

    const result = await listPaymentSubmissionsForMerchant(
      auth.supabase,
      auth.identity,
      searchParamsToObject(request.nextUrl.searchParams),
    );
    return jsonServiceResult(result, 200);
  } catch {
    return jsonError(
      makeError(500, "INTERNAL_ERROR", "We couldn't load payment submissions."),
    );
  }
}
