import type { SupabaseClient } from "@supabase/supabase-js";
import {
  mapResendError,
  mapSignInError,
  mapSignOutError,
  mapSignUpError,
  mapVerifyOtpError,
} from "./errors";
import {
  emailSchema,
  firstIssueMessage,
  signInSchema,
  signUpSchema,
  verifyEmailOtpSchema,
} from "./validation";

export type AuthClient = Pick<SupabaseClient, "auth">;

export type VerifiedIdentity = {
  userId: string;
  email: string | null;
  claims: Record<string, unknown>;
};

export type SignUpOutcome =
  | { status: "signed_in" }
  | { status: "confirmation_required"; email: string }
  | { status: "error"; message: string };

export type SignInOutcome = { status: "signed_in" } | { status: "error"; message: string };

export type SignOutOutcome = { status: "signed_out" } | { status: "error"; message: string };

export type ResendOutcome =
  { status: "sent"; message: string } | { status: "error"; message: string };

export type VerifyOtpType = "signup" | "email";

export type VerifyOtpOutcome = { status: "verified" } | { status: "error"; message: string };

/**
 * Verify identity server-side from the session JWT claims. Never falls back to
 * getSession() for authorization. Requires an authenticated user JWT.
 */
export async function getVerifiedIdentity(client: AuthClient): Promise<VerifiedIdentity | null> {
  try {
    const { data, error } = await client.auth.getClaims();
    if (error || !data?.claims || typeof data.claims !== "object") return null;

    const claims = data.claims as unknown as Record<string, unknown>;
    const userId = claims.sub;
    if (typeof userId !== "string" || userId.length === 0) return null;
    if (claims.role !== "authenticated") return null;

    return {
      userId,
      email: typeof claims.email === "string" ? claims.email : null,
      claims,
    };
  } catch {
    return null;
  }
}

export async function signUpWithPassword(
  client: AuthClient,
  input: { email: unknown; password: unknown; confirmPassword: unknown },
  options: { emailRedirectTo: string },
): Promise<SignUpOutcome> {
  const parsed = signUpSchema.safeParse(input);
  if (!parsed.success) {
    return { status: "error", message: firstIssueMessage(parsed.error) };
  }

  try {
    const { data, error } = await client.auth.signUp({
      email: parsed.data.email,
      password: parsed.data.password,
      options: { emailRedirectTo: options.emailRedirectTo },
    });

    if (error) {
      return { status: "error", message: mapSignUpError(error) };
    }

    // Email confirmation disabled: Supabase returns an active session.
    if (data.session && data.user) {
      return { status: "signed_in" };
    }

    // Email confirmation enabled: no session until the emailed link is verified.
    // Return a generic confirmation state even if Supabase obfuscated an
    // existing account, to avoid account enumeration.
    if (data.user || data.session === null) {
      return { status: "confirmation_required", email: parsed.data.email };
    }

    return { status: "error", message: "We couldn't create your account. Please try again." };
  } catch {
    return {
      status: "error",
      message: "We couldn't create your account right now. Please try again.",
    };
  }
}

export async function signInWithPassword(
  client: AuthClient,
  input: { email: unknown; password: unknown },
): Promise<SignInOutcome> {
  const parsed = signInSchema.safeParse(input);
  if (!parsed.success) {
    return { status: "error", message: firstIssueMessage(parsed.error) };
  }

  try {
    const { data, error } = await client.auth.signInWithPassword({
      email: parsed.data.email,
      password: parsed.data.password,
    });

    if (error) {
      return { status: "error", message: mapSignInError(error) };
    }
    if (!data.session || !data.user) {
      return { status: "error", message: "Email or password is incorrect." };
    }
    return { status: "signed_in" };
  } catch {
    return { status: "error", message: "We couldn't sign you in right now. Please try again." };
  }
}

export async function signOutAuth(client: AuthClient): Promise<SignOutOutcome> {
  try {
    const { error } = await client.auth.signOut();
    if (error) {
      return { status: "error", message: mapSignOutError() };
    }
    return { status: "signed_out" };
  } catch {
    return { status: "error", message: mapSignOutError() };
  }
}

export async function resendConfirmationEmail(
  client: AuthClient,
  input: { email: unknown },
  options: { emailRedirectTo: string },
): Promise<ResendOutcome> {
  const parsed = emailSchema.safeParse(input.email);
  if (!parsed.success) {
    return { status: "error", message: "Enter a valid email address." };
  }

  try {
    const { error } = await client.auth.resend({
      type: "signup",
      email: parsed.data,
      options: { emailRedirectTo: options.emailRedirectTo },
    });
    const mappedError = mapResendError(error);
    if (mappedError) {
      return { status: "error", message: mappedError };
    }
    return {
      status: "sent",
      message: "If that address needs confirmation, a new confirmation link has been sent.",
    };
  } catch {
    return {
      status: "error",
      message: "We couldn't resend the email right now. Please try again.",
    };
  }
}

export async function verifyEmailOtp(
  client: AuthClient,
  input: { email: unknown; token: unknown; type?: unknown },
): Promise<VerifyOtpOutcome> {
  const parsed = verifyEmailOtpSchema.safeParse({
    email: input.email,
    token: input.token,
    type: input.type ?? "signup",
  });
  if (!parsed.success) {
    return { status: "error", message: firstIssueMessage(parsed.error) };
  }

  try {
    const { data, error } = await client.auth.verifyOtp({
      email: parsed.data.email,
      token: parsed.data.token,
      type: parsed.data.type,
    });

    if (error) {
      return { status: "error", message: mapVerifyOtpError(error) };
    }
    if (!data.session && !data.user) {
      return { status: "error", message: mapVerifyOtpError(null) };
    }
    return { status: "verified" };
  } catch {
    return {
      status: "error",
      message: "We couldn't verify your code right now. Please try again.",
    };
  }
}
