import type { NextRequest } from "next/server";
import { makeError } from "@/lib/payments/errors";
import { createStorageAdminClient, jsonError, jsonServiceResult } from "@/lib/payments/http";
import {
  getWebhookSecret,
  isSupportedWebhookProvider,
  processProviderWebhook,
  verifyWebhookSignature,
  WEBHOOK_SIGNATURE_HEADER,
} from "@/lib/payments/webhook";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ provider: string }>;
};

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const { provider } = await context.params;
    if (!isSupportedWebhookProvider(provider)) {
      return jsonError(
        makeError(
          404,
          "NOT_FOUND",
          "Unsupported payment provider webhook. Only the sandbox provider is enabled.",
        ),
      );
    }

    const secret = getWebhookSecret();
    if (!secret) {
      return jsonError(
        makeError(503, "SERVICE_UNAVAILABLE", "Webhook verification secret is not configured."),
      );
    }

    const rawBody = await request.text();
    const signatureHeader = request.headers.get(WEBHOOK_SIGNATURE_HEADER);

    if (!verifyWebhookSignature(rawBody, signatureHeader, secret)) {
      return jsonError(
        makeError(401, "UNAUTHORIZED", "Invalid or missing webhook signature."),
      );
    }

    const adminResult = createStorageAdminClient();
    if (!adminResult.ok) {
      return adminResult.response;
    }

    const result = await processProviderWebhook(adminResult.supabase, {
      provider,
      rawBody,
      signatureHeader,
      secret,
    });
    return jsonServiceResult(result, 200);
  } catch {
    return jsonError(
      makeError(500, "INTERNAL_ERROR", "We couldn't process this webhook event."),
    );
  }
}
