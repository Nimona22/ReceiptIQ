import { sanitizeNextPath } from "./routing";

export const ALLOWED_OTP_TYPES = [
  "signup",
  "invite",
  "magiclink",
  "recovery",
  "email_change",
  "email",
] as const;

export type AllowedOtpType = (typeof ALLOWED_OTP_TYPES)[number];

export type CallbackPlan =
  | { kind: "exchange_code"; code: string; next: string }
  | { kind: "verify_otp"; tokenHash: string; type: AllowedOtpType; next: string }
  | { kind: "error"; errorCode: "access_denied" | "callback_failed"; next: string };

export function isAllowedOtpType(value: string | null): value is AllowedOtpType {
  return value !== null && (ALLOWED_OTP_TYPES as readonly string[]).includes(value);
}

export function planAuthCallback(params: URLSearchParams): CallbackPlan {
  const next = sanitizeNextPath(params.get("next"));

  const providerError = params.get("error") ?? params.get("error_code");
  if (providerError) {
    return { kind: "error", errorCode: "access_denied", next };
  }

  const code = params.get("code");
  if (code) {
    return { kind: "exchange_code", code, next };
  }

  const tokenHash = params.get("token_hash");
  const type = params.get("type");
  if (tokenHash && isAllowedOtpType(type)) {
    return { kind: "verify_otp", tokenHash, type, next };
  }

  return { kind: "error", errorCode: "callback_failed", next };
}
