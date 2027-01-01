import { fail, type ServiceResult } from "../../../../lib/payments/errors";
import {
  getWebhookSecret,
  isSupportedWebhookProvider,
  processProviderWebhook,
  WEBHOOK_SIGNATURE_HEADER,
  type WebhookSimulationResponseDTO,
} from "../../../../lib/payments/webhook";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ provider: string }>;
};

// Keep simulation responses independent of HTTP helpers that import database clients.
function jsonWebhookResult(result: ServiceResult<WebhookSimulationResponseDTO>): Response {
  return Response.json(
    result.ok ? result.data : { error: { code: result.error.code, message: result.error.message } },
    {
      status: result.ok ? 200 : result.error.status,
      headers: {
        "Cache-Control": "private, no-cache, no-store, must-revalidate, max-age=0",
        Expires: "0",
        Pragma: "no-cache",
      },
    },
  );
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const { provider } = await context.params;
    if (!isSupportedWebhookProvider(provider)) {
      return jsonWebhookResult(
        fail(
          404,
          "NOT_FOUND",
          "Unsupported payment provider webhook. Only sandbox simulation is available.",
        ),
      );
    }

    const secret = getWebhookSecret();
    if (!secret) {
      return jsonWebhookResult(
        fail(503, "SERVICE_UNAVAILABLE", "Webhook verification secret is not configured."),
      );
    }

    return jsonWebhookResult(
      await processProviderWebhook({
        provider,
        rawBody: await request.text(),
        signatureHeader: request.headers.get(WEBHOOK_SIGNATURE_HEADER),
        secret,
      }),
    );
  } catch {
    return jsonWebhookResult(
      fail(500, "INTERNAL_ERROR", "We couldn't process this sandbox simulation."),
    );
  }
}
