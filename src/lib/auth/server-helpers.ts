import { headers } from "next/headers";
import { normalizeAppUrl } from "./urls";

export function readFormField(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

/**
 * Resolve the public application origin for email redirect URLs. Prefer the
 * configured NEXT_PUBLIC_APP_URL; fall back to request headers in local dev.
 */
export async function resolveAppUrl(): Promise<string | null> {
  const configured = normalizeAppUrl(process.env.NEXT_PUBLIC_APP_URL);
  if (configured) return configured;

  const headerStore = await headers();
  const origin = normalizeAppUrl(headerStore.get("origin"));
  if (origin) return origin;

  const host = headerStore.get("host");
  if (!host) return null;
  const protocol = headerStore.get("x-forwarded-proto") === "https" ? "https" : "http";
  return normalizeAppUrl(`${protocol}://${host}`);
}
