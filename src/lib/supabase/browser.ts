"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseConfig } from "./config";
import type { Database } from "./database.types";

/**
 * Browser Supabase client. Uses only the public project URL and publishable
 * key; authorization is enforced by RLS and server-side checks.
 */
export function createBrowserSupabaseClient(): SupabaseClient<Database> {
  const { url, publishableKey } = getSupabaseConfig();
  return createBrowserClient<Database>(url, publishableKey);
}
