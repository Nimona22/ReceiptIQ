import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { getSupabaseConfig } from "./config";
import type { Database } from "./database.types";

/**
 * Request-scoped Supabase server client using cookie-based SSR sessions.
 * Create a new client per request; never cache it across requests.
 */
export async function createServerSupabaseClient(): Promise<SupabaseClient<Database>> {
  const { url, publishableKey } = getSupabaseConfig();
  const cookieStore = await cookies();

  return createServerClient<Database>(url, publishableKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        } catch {
          // Server Components cannot write cookies. The middleware refreshes
          // sessions for those requests; Server Actions and Route Handlers can
          // write cookies and will land here successfully.
        }
      },
    },
  });
}
