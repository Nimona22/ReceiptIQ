import { MAX_AMOUNT_BIRR, type RequestStatus } from "../demo-domain";

const TERMINAL_REQUEST_STATUSES: ReadonlySet<string> = new Set([
  "verified",
  "manually_confirmed",
  "rejected",
  "cancelled",
]);

export function formatMoneyMinor(amountMinor: number, currency: string = "ETB"): string {
  const safeCurrency = /^[A-Z]{3}$/.test(currency.trim().toUpperCase())
    ? currency.trim().toUpperCase()
    : "ETB";
  const sign = amountMinor < 0 ? "-" : "";
  const abs = Math.abs(Math.trunc(amountMinor));
  const whole = Math.floor(abs / 100);
  const fraction = String(abs % 100).padStart(2, "0");

  try {
    const formattedWhole = new Intl.NumberFormat("en-US", {
      maximumFractionDigits: 0,
    }).format(whole);
    return `${sign}${safeCurrency} ${formattedWhole}.${fraction}`;
  } catch {
    return `${sign}${safeCurrency} ${whole}.${fraction}`;
  }
}

export function formatLocalDateTime(isoUtc: string): string {
  const parsed = new Date(isoUtc);
  if (Number.isNaN(parsed.getTime())) return isoUtc;
  return new Intl.DateTimeFormat("en-ET", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(parsed);
}

/**
 * Parse a decimal amount string (e.g. "125.50") into integer minor units
 * using string arithmetic so floating-point rounding never occurs.
 */
export function parseDecimalToMinorUnits(
  raw: string,
  currency: string = "ETB",
): { ok: true; minor: number } | { ok: false; message: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, message: `Enter a valid amount greater than 0 ${currency}.` };
  }
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
    return { ok: false, message: "Enter a positive amount with up to 2 decimal places." };
  }

  const [wholePart = "", fracPart = ""] = trimmed.split(".");
  const normalizedWhole = BigInt(wholePart);
  const normalizedFrac = BigInt(fracPart.padEnd(2, "0"));
  const minorBig = normalizedWhole * BigInt(100) + normalizedFrac;
  const maxMinorBig = BigInt(MAX_AMOUNT_BIRR) * BigInt(100);

  if (minorBig <= BigInt(0)) {
    return { ok: false, message: `Enter a valid amount greater than 0 ${currency}.` };
  }
  if (minorBig > maxMinorBig) {
    return {
      ok: false,
      message: `Amount must not exceed ${MAX_AMOUNT_BIRR.toLocaleString("en-US")} ${currency}.`,
    };
  }
  if (minorBig > BigInt(Number.MAX_SAFE_INTEGER)) {
    return { ok: false, message: "Amount exceeds the supported limit." };
  }

  return { ok: true, minor: Number(minorBig) };
}

export function getEffectiveStatus(
  status: RequestStatus,
  expiresAt: string | null,
  nowMs: number = Date.now(),
): RequestStatus {
  if (status === "expired") return "expired";
  if (TERMINAL_REQUEST_STATUSES.has(status)) return status;
  if (!expiresAt) return status;
  const expiryMs = Date.parse(expiresAt);
  if (Number.isFinite(expiryMs) && expiryMs <= nowMs) return "expired";
  return status;
}

export function getApiErrorMessage(payload: unknown, fallback: string): string {
  if (
    payload !== null &&
    typeof payload === "object" &&
    "error" in payload &&
    payload.error !== null &&
    typeof payload.error === "object" &&
    "message" in payload.error &&
    typeof payload.error.message === "string" &&
    payload.error.message.trim().length > 0
  ) {
    return payload.error.message;
  }
  return fallback;
}

export function initialsFromLabel(label: string): string {
  const parts = label
    .replace(/[^\p{L}\p{N} ]/gu, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "?";
  return parts
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}
