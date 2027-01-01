export type AuthErrorLike = {
  code?: string | null;
  message?: string | null;
  status?: number | null;
};

const GENERIC_SIGN_IN_ERROR = "Email or password is incorrect.";
const GENERIC_SIGN_UP_ERROR = "We couldn't create your account right now. Please try again.";
const RATE_LIMIT_ERROR = "Too many attempts. Wait a moment and try again.";
const INVALID_OTP_ERROR =
  "That code is invalid or has expired. Check the digits or request a new code.";
const GENERIC_VERIFY_OTP_ERROR = "We couldn't verify your code right now. Please try again.";

export function mapSignUpError(error: AuthErrorLike | null | undefined): string {
  if (!error) return GENERIC_SIGN_UP_ERROR;
  if (
    error.status === 429 ||
    error.code === "over_email_send_rate_limit" ||
    error.code === "over_request_rate_limit"
  ) {
    return RATE_LIMIT_ERROR;
  }
  switch (error.code) {
    case "user_already_exists":
    case "email_exists":
      return "An account with this email may already exist. Try signing in or resetting your password.";
    case "weak_password":
      return "Choose a stronger password.";
    case "email_address_invalid":
      return "Enter a valid email address.";
    case "signup_disabled":
      return "New account sign-ups are currently disabled.";
    default:
      return GENERIC_SIGN_UP_ERROR;
  }
}

export function mapSignInError(error: AuthErrorLike | null | undefined): string {
  if (!error) return GENERIC_SIGN_IN_ERROR;
  if (error.status === 429 || error.code === "over_request_rate_limit") {
    return RATE_LIMIT_ERROR;
  }
  switch (error.code) {
    case "email_not_confirmed":
      return "Confirm your email address before signing in. Check your inbox for the confirmation link.";
    case "invalid_credentials":
    case "user_not_found":
    case "validation_failed":
      return GENERIC_SIGN_IN_ERROR;
    default:
      return "We couldn't sign you in right now. Please try again.";
  }
}

export function mapSignOutError(): string {
  return "We couldn't sign you out right now. Please try again.";
}

export function mapResendError(error: AuthErrorLike | null | undefined): string | null {
  if (!error) return null;
  if (
    error.status === 429 ||
    error.code === "over_email_send_rate_limit" ||
    error.code === "over_request_rate_limit"
  ) {
    return RATE_LIMIT_ERROR;
  }
  return null;
}

export function mapVerifyOtpError(error: AuthErrorLike | null | undefined): string {
  if (!error) return INVALID_OTP_ERROR;
  if (
    error.status === 429 ||
    error.code === "over_email_send_rate_limit" ||
    error.code === "over_request_rate_limit"
  ) {
    return RATE_LIMIT_ERROR;
  }
  switch (error.code) {
    case "otp_expired":
    case "otp_disabled":
    case "invalid_credentials":
    case "validation_failed":
    case "flow_state_expired":
    case "flow_state_not_found":
      return INVALID_OTP_ERROR;
    default:
      if (typeof error.status === "number" && error.status >= 400 && error.status < 500) {
        return INVALID_OTP_ERROR;
      }
      return GENERIC_VERIFY_OTP_ERROR;
  }
}

export function getAuthPageMessage(input: {
  error?: string | null;
  status?: string | null;
}): string | null {
  if (input.error) {
    switch (input.error) {
      case "callback_failed":
        return "We couldn't complete email confirmation or sign-in. The link may have expired. Request a new link or sign in again.";
      case "unavailable":
        return "Authentication is not configured yet.";
      case "access_denied":
        return "Sign-in was cancelled.";
      default:
        return "Something went wrong while signing in. Please try again.";
    }
  }
  if (input.status === "signed_out") {
    return "You have been signed out.";
  }
  return null;
}
