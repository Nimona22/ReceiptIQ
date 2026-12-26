export const DEFAULT_AUTHENTICATED_PATH = "/workspace";

export function sanitizeNextPath(
  value: string | null | undefined,
  fallback: string = DEFAULT_AUTHENTICATED_PATH,
): string {
  if (typeof value !== "string") return fallback;
  const candidate = value.trim();
  if (!candidate || candidate.length > 512) return fallback;
  if (!candidate.startsWith("/") || candidate.startsWith("//")) return fallback;
  if (/[\\\r\n\t]/.test(candidate)) return fallback;

  try {
    const parsed = new URL(candidate, "http://receiptiq.local");
    if (parsed.origin !== "http://receiptiq.local") return fallback;
    if (!parsed.pathname.startsWith("/") || parsed.pathname.startsWith("//")) return fallback;
    if (parsed.pathname === "/auth" || parsed.pathname.startsWith("/auth/")) return fallback;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}

export function isProtectedPath(pathname: string): boolean {
  return pathname === "/workspace" || pathname.startsWith("/workspace/");
}

export type RouteAccessDecision =
  | { type: "allow" }
  | { type: "redirect"; location: string };

export function decideRouteAccess(input: {
  pathname: string;
  search?: string;
  hasAuthenticatedUser: boolean;
}): RouteAccessDecision {
  if (isProtectedPath(input.pathname) && !input.hasAuthenticatedUser) {
    const requested = `${input.pathname}${input.search ?? ""}`;
    const next = sanitizeNextPath(requested);
    return {
      type: "redirect",
      location: `/sign-in?next=${encodeURIComponent(next)}`,
    };
  }
  return { type: "allow" };
}
