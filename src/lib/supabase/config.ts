const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

export type SupabaseConfig = {
  url: string;
  publishableKey: string;
};

function assertPublishableKey(key: string) {
  if (key.startsWith("sb_secret_")) {
    throw new Error("Supabase secret keys must never be used in client or shared code.");
  }

  // Legacy anon keys are JWTs. Reject a service_role JWT if one was configured
  // by mistake instead of a publishable/anon key.
  const parts = key.split(".");
  if (parts.length === 3 && parts[1] && typeof atob === "function") {
    try {
      const normalized = parts[1].replace(/-/g, "+").replace(/_/g, "/");
      const padded = normalized.padEnd(
        normalized.length + ((4 - (normalized.length % 4)) % 4),
        "=",
      );
      const bytes = Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
      const payload = JSON.parse(new TextDecoder().decode(bytes)) as { role?: unknown };
      if (payload.role === "service_role") {
        throw new Error("Supabase service-role keys must never be used in client or shared code.");
      }
    } catch (error) {
      if (error instanceof Error && error.message.includes("service-role")) {
        throw error;
      }
      // Not a decodable JWT; the publishable key format may be opaque.
    }
  }
}

export function isSupabaseConfigured(): boolean {
  return Boolean(SUPABASE_URL?.trim() && SUPABASE_PUBLISHABLE_KEY?.trim());
}

export function getSupabaseConfig(): SupabaseConfig {
  const url = SUPABASE_URL?.trim();
  const publishableKey = SUPABASE_PUBLISHABLE_KEY?.trim();

  if (!url || !publishableKey) {
    throw new Error(
      "Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.",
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

  assertPublishableKey(publishableKey);

  return { url, publishableKey };
}
