import { NextResponse, type NextRequest } from "next/server";
import { planAuthCallback } from "@/lib/auth/callback";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-cache, no-store, must-revalidate, max-age=0",
  Expires: "0",
  Pragma: "no-cache",
} as const;

function redirectToSignIn(request: NextRequest, errorCode: string, next: string): NextResponse {
  const url = new URL("/sign-in", request.url);
  url.searchParams.set("error", errorCode);
  url.searchParams.set("next", next);
  const response = NextResponse.redirect(url);
  Object.entries(NO_STORE_HEADERS).forEach(([key, value]) => response.headers.set(key, value));
  return response;
}

export async function GET(request: NextRequest) {
  const plan = planAuthCallback(request.nextUrl.searchParams);

  if (!isSupabaseConfigured()) {
    return redirectToSignIn(request, "unavailable", plan.next);
  }

  if (plan.kind === "error") {
    return redirectToSignIn(request, plan.errorCode, plan.next);
  }

  const supabase = await createServerSupabaseClient();
  let failed = false;

  try {
    if (plan.kind === "exchange_code") {
      const { error } = await supabase.auth.exchangeCodeForSession(plan.code);
      failed = Boolean(error);
    } else {
      const { error } = await supabase.auth.verifyOtp({
        token_hash: plan.tokenHash,
        type: plan.type,
      });
      failed = Boolean(error);
    }
  } catch {
    failed = true;
  }

  if (failed) {
    return redirectToSignIn(request, "callback_failed", plan.next);
  }

  const response = NextResponse.redirect(new URL(plan.next, request.url));
  Object.entries(NO_STORE_HEADERS).forEach(([key, value]) => response.headers.set(key, value));
  return response;
}
