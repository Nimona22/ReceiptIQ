import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getVerifiedIdentity, type VerifiedIdentity } from "@/lib/auth/flows";
import { createAdminSupabaseClient, isSupabaseAdminConfigured } from "@/lib/supabase/admin";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import type { Database } from "@/lib/supabase/database.types";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { makeError, type ServiceError, type ServiceResult } from "./errors";
import { extractClientIp, type RateLimiter } from "./rate-limit";

export const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-cache, no-store, must-revalidate, max-age=0",
  Expires: "0",
  Pragma: "no-cache",
} as const;

export function jsonSuccess<T>(
  data: T,
  status: number = 200,
  extraHeaders?: Record<string, string>,
): NextResponse {
  const response = NextResponse.json(data, { status });
  Object.entries(NO_STORE_HEADERS).forEach(([key, value]) => response.headers.set(key, value));
  if (extraHeaders) {
    Object.entries(extraHeaders).forEach(([key, value]) => response.headers.set(key, value));
  }
  return response;
}

export function jsonError(
  error: ServiceError,
  extraHeaders?: Record<string, string>,
): NextResponse {
  const response = NextResponse.json(
    {
      error: {
        code: error.code,
        message: error.message,
      },
    },
    { status: error.status },
  );
  Object.entries(NO_STORE_HEADERS).forEach(([key, value]) => response.headers.set(key, value));
  if (error.status === 429 && error.retryAfterSeconds !== undefined) {
    response.headers.set("Retry-After", String(error.retryAfterSeconds));
  }
  if (extraHeaders) {
    Object.entries(extraHeaders).forEach(([key, value]) => response.headers.set(key, value));
  }
  return response;
}

export function jsonServiceResult<T>(
  result: ServiceResult<T>,
  successStatus: number = 200,
  extraHeaders?: Record<string, string>,
): NextResponse {
  if (!result.ok) {
    return jsonError(result.error, extraHeaders);
  }
  return jsonSuccess(result.data, successStatus, extraHeaders);
}

export async function readJsonBody(
  request: Request,
): Promise<ServiceResult<Record<string, unknown>>> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return {
      ok: false,
      error: makeError(400, "BAD_REQUEST", "Request body must be valid JSON."),
    };
  }

  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return {
      ok: false,
      error: makeError(400, "BAD_REQUEST", "Request body must be a JSON object."),
    };
  }

  return { ok: true, data: body as Record<string, unknown> };
}

export function searchParamsToObject(
  searchParams: URLSearchParams,
): Record<string, string | undefined> {
  const result: Record<string, string | undefined> = {};
  for (const [key, value] of searchParams.entries()) {
    result[key] = value;
  }
  return result;
}

export async function createPublicSupabaseClient(): Promise<
  { ok: true; supabase: SupabaseClient<Database> } | { ok: false; response: NextResponse }
> {
  if (!isSupabaseConfigured()) {
    return {
      ok: false,
      response: jsonError(
        makeError(503, "SERVICE_UNAVAILABLE", "Payment service is not configured yet."),
      ),
    };
  }

  try {
    const supabase = await createServerSupabaseClient();
    return { ok: true, supabase };
  } catch {
    return {
      ok: false,
      response: jsonError(
        makeError(500, "INTERNAL_ERROR", "We couldn't connect to the payment service."),
      ),
    };
  }
}

export function createStorageAdminClient():
  { ok: true; supabase: SupabaseClient<Database> } | { ok: false; response: NextResponse } {
  if (!isSupabaseAdminConfigured()) {
    return {
      ok: false,
      response: jsonError(
        makeError(503, "SERVICE_UNAVAILABLE", "Evidence storage is not configured yet."),
      ),
    };
  }

  try {
    const supabase = createAdminSupabaseClient();
    return { ok: true, supabase };
  } catch {
    return {
      ok: false,
      response: jsonError(
        makeError(500, "INTERNAL_ERROR", "We couldn't connect to evidence storage."),
      ),
    };
  }
}

export async function requireAuthenticatedClient(): Promise<
  | { ok: true; supabase: SupabaseClient<Database>; identity: VerifiedIdentity }
  | { ok: false; response: NextResponse }
> {
  const clientResult = await createPublicSupabaseClient();
  if (!clientResult.ok) return clientResult;

  const identity = await getVerifiedIdentity(clientResult.supabase);
  if (!identity) {
    return {
      ok: false,
      response: jsonError(makeError(401, "UNAUTHORIZED", "Authentication is required.")),
    };
  }

  return { ok: true, supabase: clientResult.supabase, identity };
}

export function checkRateLimit(
  request: Request,
  limiter: RateLimiter,
  routeKey: string,
): { headers: Record<string, string>; blockedResponse: NextResponse | null } {
  const ip = extractClientIp(request.headers);
  const decision = limiter.check(`${routeKey}:${ip}`);
  const headers: Record<string, string> = {
    "X-RateLimit-Limit": String(decision.limit),
    "X-RateLimit-Remaining": String(decision.remaining),
    "X-RateLimit-Reset": String(Math.ceil(decision.resetAtMs / 1000)),
  };

  if (!decision.allowed) {
    return {
      headers,
      blockedResponse: jsonError(
        makeError(
          429,
          "RATE_LIMITED",
          "Too many requests. Please wait a moment and try again.",
          decision.retryAfterSeconds,
        ),
        headers,
      ),
    };
  }

  return { headers, blockedResponse: null };
}
