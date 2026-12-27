import type { NextRequest } from "next/server";
import { makeError } from "@/lib/payments/errors";
import {
  createStorageAdminClient,
  jsonError,
  jsonServiceResult,
  requireAuthenticatedClient,
} from "@/lib/payments/http";
import { getEvidenceViewUrlForMerchant } from "@/lib/payments/service";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(_request: NextRequest, context: RouteContext) {
  try {
    const auth = await requireAuthenticatedClient();
    if (!auth.ok) return auth.response;

    const storageResult = createStorageAdminClient();
    if (!storageResult.ok) return storageResult.response;

    const { id } = await context.params;
    const result = await getEvidenceViewUrlForMerchant(
      auth.supabase,
      storageResult.supabase,
      auth.identity,
      id,
    );
    return jsonServiceResult(result, 200);
  } catch {
    return jsonError(
      makeError(500, "INTERNAL_ERROR", "We couldn't generate an evidence viewing link."),
    );
  }
}
