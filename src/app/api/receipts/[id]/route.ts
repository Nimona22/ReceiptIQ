import type { NextRequest } from "next/server";
import { makeError } from "@/lib/payments/errors";
import {
  createStorageAdminClient,
  jsonError,
  jsonServiceResult,
  readJsonBody,
  requireAuthenticatedClient,
} from "@/lib/payments/http";
import {
  confirmReceiptFieldsForMerchant,
  getReceiptDetailForMerchant,
} from "@/lib/receipts/service";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(_request: NextRequest, context: RouteContext) {
  try {
    const auth = await requireAuthenticatedClient();
    if (!auth.ok) return auth.response;

    // Signed view URL is optional on receipt detail: if storage isn't
    // configured yet, metadata still returns cleanly with signedViewUrl = null.
    const storageResult = createStorageAdminClient();
    const storageClient = storageResult.ok ? storageResult.supabase : null;

    const { id } = await context.params;
    const result = await getReceiptDetailForMerchant(
      auth.supabase,
      storageClient,
      auth.identity,
      id,
    );
    return jsonServiceResult(result, 200);
  } catch {
    return jsonError(
      makeError(500, "INTERNAL_ERROR", "We couldn't load this receipt."),
    );
  }
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    const auth = await requireAuthenticatedClient();
    if (!auth.ok) return auth.response;

    const bodyResult = await readJsonBody(request);
    if (!bodyResult.ok) return jsonError(bodyResult.error);

    const { id } = await context.params;
    const result = await confirmReceiptFieldsForMerchant(
      auth.supabase,
      auth.identity,
      id,
      bodyResult.data,
    );
    return jsonServiceResult(result, 200);
  } catch {
    return jsonError(
      makeError(500, "INTERNAL_ERROR", "We couldn't update this receipt."),
    );
  }
}
