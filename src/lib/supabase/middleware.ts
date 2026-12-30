import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { decideRouteAccess } from "@/lib/auth/routing";
import { getSupabaseConfig, isSupabaseConfigured } from "./config";

/**
 * Refresh the Supabase SSR session and enforce route access. Called by the
 * Next.js middleware on every non-static request.
 */
export async function updateSession(request: NextRequest): Promise<NextResponse> {
  if (!isSupabaseConfigured()) {
    // Keep the browser demo usable when Supabase env vars are not set yet.
    return NextResponse.next({ request });
  }

  let config;
  try {
    config = getSupabaseConfig();
  } catch {
    return NextResponse.next({ request });
  }

  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(config.url, config.publishableKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        supabaseResponse = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => {
          supabaseResponse.cookies.set(name, value, options);
        });
        Object.entries(headers).forEach(([key, value]) => {
          supabaseResponse.headers.set(key, value);
        });
      },
    },
  });

  let hasAuthenticatedUser = false;
  try {
    const { data, error } = await supabase.auth.getClaims();
    const claims = data?.claims as unknown as Record<string, unknown> | undefined;
    hasAuthenticatedUser =
      !error &&
      claims !== undefined &&
      typeof claims.sub === "string" &&
      claims.sub.length > 0 &&
      claims.role === "authenticated";
  } catch {
    hasAuthenticatedUser = false;
  }

  const decision = decideRouteAccess({
    pathname: request.nextUrl.pathname,
    search: request.nextUrl.search,
    hasAuthenticatedUser,
  });

  if (decision.type === "redirect") {
    const redirectResponse = NextResponse.redirect(new URL(decision.location, request.url));
    supabaseResponse.cookies.getAll().forEach((cookie) => {
      redirectResponse.cookies.set(cookie);
    });
    ["Cache-Control", "Expires", "Pragma"].forEach((header) => {
      const value = supabaseResponse.headers.get(header);
      if (value) redirectResponse.headers.set(header, value);
    });
    redirectResponse.headers.set(
      "Cache-Control",
      "private, no-cache, no-store, must-revalidate, max-age=0",
    );
    return redirectResponse;
  }

  return supabaseResponse;
}
