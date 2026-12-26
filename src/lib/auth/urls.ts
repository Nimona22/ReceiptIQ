import { sanitizeNextPath } from "./routing";

export function normalizeAppUrl(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const candidate = value.trim();
  if (!candidate) return null;

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    if (parsed.username || parsed.password) return null;
    if (parsed.search || parsed.hash) return null;
    const pathname = parsed.pathname.replace(/\/+$/, "");
    return `${parsed.origin}${pathname}`;
  } catch {
    return null;
  }
}

export function buildEmailRedirectTo(
  appUrl: string | null | undefined,
  nextPath: string | null | undefined,
): string | null {
  const base = normalizeAppUrl(appUrl);
  if (!base) return null;
  return `${base}/auth/callback?next=${encodeURIComponent(sanitizeNextPath(nextPath))}`;
}

