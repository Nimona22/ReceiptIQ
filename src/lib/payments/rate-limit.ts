export type RateLimitDecision = {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAtMs: number;
  retryAfterSeconds: number;
};

/**
 * Storage-agnostic rate-limiter contract so an external store (e.g. Redis or
 * Upstash) can replace the default in-memory sliding-window implementation
 * without changing route handlers.
 */
export interface RateLimiter {
  check(key: string): RateLimitDecision;
}

export type SlidingWindowRateLimiterOptions = {
  maxRequests: number;
  windowMs: number;
  maxKeys?: number;
  now?: () => number;
};

const DEFAULT_MAX_KEYS = 10_000;
const MAX_IP_LENGTH = 64;

export function createSlidingWindowRateLimiter(
  options: SlidingWindowRateLimiterOptions,
): RateLimiter {
  const { maxRequests, windowMs, maxKeys = DEFAULT_MAX_KEYS, now = () => Date.now() } = options;

  if (!Number.isInteger(maxRequests) || maxRequests <= 0) {
    throw new Error("maxRequests must be a positive integer.");
  }
  if (!Number.isInteger(windowMs) || windowMs <= 0) {
    throw new Error("windowMs must be a positive integer.");
  }
  if (!Number.isInteger(maxKeys) || maxKeys <= 0) {
    throw new Error("maxKeys must be a positive integer.");
  }

  const buckets = new Map<string, number[]>();

  function pruneExpired(currentMs: number) {
    const cutoff = currentMs - windowMs;
    for (const [key, timestamps] of buckets) {
      const latest = timestamps[timestamps.length - 1];
      if (latest === undefined || latest <= cutoff) {
        buckets.delete(key);
      }
    }
  }

  function evictOldestIfFull(currentMs: number) {
    if (buckets.size < maxKeys) return;
    pruneExpired(currentMs);
    while (buckets.size >= maxKeys) {
      const oldestKey = buckets.keys().next().value;
      if (oldestKey === undefined) break;
      buckets.delete(oldestKey);
    }
  }

  return {
    check(key: string): RateLimitDecision {
      const currentMs = now();
      const cutoff = currentMs - windowMs;
      const normalizedKey = key.trim().slice(0, 256) || "unknown";

      const existing = buckets.get(normalizedKey);
      const active = existing ? existing.filter((ts) => ts > cutoff) : [];

      if (active.length >= maxRequests) {
        const oldest = active[0] ?? currentMs;
        const resetAtMs = oldest + windowMs;
        const retryAfterSeconds = Math.max(1, Math.ceil((resetAtMs - currentMs) / 1000));
        // Keep the pruned bucket in place.
        buckets.delete(normalizedKey);
        buckets.set(normalizedKey, active);
        return {
          allowed: false,
          limit: maxRequests,
          remaining: 0,
          resetAtMs,
          retryAfterSeconds,
        };
      }

      if (!buckets.has(normalizedKey)) {
        evictOldestIfFull(currentMs);
      } else {
        buckets.delete(normalizedKey);
      }

      active.push(currentMs);
      buckets.set(normalizedKey, active);

      const oldest = active[0] ?? currentMs;
      return {
        allowed: true,
        limit: maxRequests,
        remaining: Math.max(0, maxRequests - active.length),
        resetAtMs: oldest + windowMs,
        retryAfterSeconds: 0,
      };
    },
  };
}

export function extractClientIp(headers: Pick<Headers, "get">): string {
  const forwardedFor = headers.get("x-forwarded-for");
  if (forwardedFor) {
    const first = forwardedFor.split(",")[0]?.trim();
    if (first) return first.slice(0, MAX_IP_LENGTH);
  }

  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, MAX_IP_LENGTH);

  return "unknown";
}

// Per-process sliding-window limiters for public customer endpoints.
// Note: in multi-instance/serverless deployments, swap in a shared store
// implementing the RateLimiter interface (e.g. Upstash Redis).
export const publicLookupRateLimiter: RateLimiter = createSlidingWindowRateLimiter({
  maxRequests: 60,
  windowMs: 60_000,
});

export const publicSubmissionRateLimiter: RateLimiter = createSlidingWindowRateLimiter({
  maxRequests: 15,
  windowMs: 60_000,
});

export const publicEvidenceUploadRateLimiter: RateLimiter = createSlidingWindowRateLimiter({
  maxRequests: 15,
  windowMs: 60_000,
});
