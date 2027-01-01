import type { NextRequest } from "next/server";
import { makeError } from "@/lib/payments/errors";
import {
  checkRateLimit,
  createPublicSupabaseClient,
  createStorageAdminClient,
  jsonError,
  jsonServiceResult,
  readJsonBody,
} from "@/lib/payments/http";
import { publicEvidenceUploadRateLimiter } from "@/lib/payments/rate-limit";
import { createEvidenceUploadUrlForPublicRequest } from "@/lib/payments/service";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ publicCode: string }>;
};

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const rateLimit = checkRateLimit(
      request,
      publicEvidenceUploadRateLimiter,
      "public_evidence_upload_url",
    );
    if (rateLimit.blockedResponse) return rateLimit.blockedResponse;

    const bodyResult = await readJsonBody(request);
    if (!bodyResult.ok) return jsonError(bodyResult.error, rateLimit.headers);

    const clientResult = await createPublicSupabaseClient();
    if (!clientResult.ok) return clientResult.response;

    const storageResult = createStorageAdminClient();
    if (!storageResult.ok) return storageResult.response;

    const { publicCode } = await context.params;
    const result = await createEvidenceUploadUrlForPublicRequest(
      clientResult.supabase,
      storageResult.supabase,
      publicCode,
      bodyResult.data,
    );
    return jsonServiceResult(result, 201, rateLimit.headers);
  } catch {
    return jsonError(
      makeError(500, "INTERNAL_ERROR", "We couldn't prepare an evidence upload URL."),
    );
  }
}
