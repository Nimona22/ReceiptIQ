import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";

/**
 * Server-only Supabase admin client used strictly for privileged storage
 * operations (minting short-lived signed upload/view URLs for the private
 * `payment-evidence` bucket) after route-level authorization checks.
 *
 * NEVER import this module from Client Components or expose SUPABASE_SECRET_KEY
 * through a NEXT_PUBLIC_ variable.
 */

export type SupabaseAdminConfig = {
  url: string;
  secretKey: string;
};

function assertServerRuntime() {
  if (typeof Reflect.get(globalThis, "window") !== "undefined") {
    throw new Error("Supabase admin client can only be used on the server.");
  }
}

function assertSecretKey(key: string) {
  if (key.startsWith("sb_publishable_")) {
    throw new Error(
      "SUPABASE_SECRET_KEY must be a server-only secret or service-role key, not a publishable key.",
    );
  }

  // If a JWT-formatted key is provided, reject an anon key by mistake.
  const parts = key.split(".");
  if (parts.length === 3 && parts[1] && typeof Buffer !== "undefined") {
    try {
      const payloadJson = Buffer.from(parts[1], "base64url").toString("utf8");
      const payload = JSON.parse(payloadJson) as { role?: unknown };
      if (payload.role === "anon") {
        throw new Error("SUPABASE_SECRET_KEY must not be an anon key.");
      }
    } catch (error) {
      if (error instanceof Error && error.message.includes("anon key")) {
        throw error;
      }
      // Opaque `sb_secret_` keys are not JWTs.
    }
  }
}

export function isSupabaseAdminConfigured(): boolean {
  assertServerRuntime();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const secretKey = process.env.SUPABASE_SECRET_KEY?.trim();
  return Boolean(url && secretKey);
}

export function getSupabaseAdminConfig(): SupabaseAdminConfig {
  assertServerRuntime();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const secretKey = process.env.SUPABASE_SECRET_KEY?.trim();

  if (!url || !secretKey) {
    throw new Error(
      "Supabase storage admin client is not configured. Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY.",
    );
  }

  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      throw new Error("invalid protocol");
    }
  } catch {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL must be a valid http(s) URL.");
  }

  assertSecretKey(secretKey);

  return { url, secretKey };
}

export function createAdminSupabaseClient(): SupabaseClient<Database> {
  const { url, secretKey } = getSupabaseAdminConfig();

  return createClient<Database>(url, secretKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
