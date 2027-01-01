import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { planAuthCallback } from "../src/lib/auth/callback";
import { getAuthPageMessage } from "../src/lib/auth/errors";
import {
  getVerifiedIdentity,
  resendConfirmationEmail,
  signInWithPassword,
  signOutAuth,
  signUpWithPassword,
  verifyEmailOtp,
  type AuthClient,
} from "../src/lib/auth/flows";
import { decideRouteAccess, sanitizeNextPath } from "../src/lib/auth/routing";
import { buildEmailRedirectTo, normalizeAppUrl } from "../src/lib/auth/urls";
import { verifyEmailOtpSchema } from "../src/lib/auth/validation";

type AuthErrorStub = { message: string; code?: string; status?: number };
type SignUpResponse = {
  data: { user: { id: string } | null; session: { access_token: string } | null };
  error: AuthErrorStub | null;
};
type SignInResponse = {
  data: { user: { id: string } | null; session: { access_token: string } | null };
  error: AuthErrorStub | null;
};
type VerifyOtpResponse = {
  data: { user: { id: string } | null; session: { access_token: string } | null };
  error: AuthErrorStub | null;
};
type ClaimsResponse = {
  data: { claims: Record<string, unknown> | null } | null;
  error: AuthErrorStub | null;
};

type FakeOverrides = {
  signUp?: (args: unknown) => Promise<SignUpResponse>;
  signIn?: (args: unknown) => Promise<SignInResponse>;
  signOut?: () => Promise<{ error: AuthErrorStub | null }>;
  resend?: (args: unknown) => Promise<{ error: AuthErrorStub | null }>;
  verifyOtp?: (args: unknown) => Promise<VerifyOtpResponse>;
  getClaims?: () => Promise<ClaimsResponse>;
};

function createFakeAuthClient(overrides: FakeOverrides = {}) {
  const calls = {
    signUp: [] as unknown[],
    signIn: [] as unknown[],
    signOut: 0,
    resend: [] as unknown[],
    verifyOtp: [] as unknown[],
    getClaims: 0,
  };

  const auth = {
    signUp: async (args: unknown) => {
      calls.signUp.push(args);
      return overrides.signUp
        ? overrides.signUp(args)
        : { data: { user: null, session: null }, error: null };
    },
    signInWithPassword: async (args: unknown) => {
      calls.signIn.push(args);
      return overrides.signIn
        ? overrides.signIn(args)
        : { data: { user: null, session: null }, error: null };
    },
    signOut: async () => {
      calls.signOut += 1;
      return overrides.signOut ? overrides.signOut() : { error: null };
    },
    resend: async (args: unknown) => {
      calls.resend.push(args);
      return overrides.resend ? overrides.resend(args) : { error: null };
    },
    verifyOtp: async (args: unknown) => {
      calls.verifyOtp.push(args);
      return overrides.verifyOtp
        ? overrides.verifyOtp(args)
        : { data: { user: null, session: null }, error: null };
    },
    getClaims: async () => {
      calls.getClaims += 1;
      return overrides.getClaims ? overrides.getClaims() : { data: { claims: null }, error: null };
    },
  };

  const client = { auth } as unknown as AuthClient;
  return { client, calls };
}

describe("ReceiptIQ auth flows", () => {
  it("sign-up reports confirmation_required when email confirmation is enabled", async () => {
    const { client, calls } = createFakeAuthClient({
      signUp: async () => ({
        data: { user: { id: "user-1" }, session: null },
        error: null,
      }),
    });

    const result = await signUpWithPassword(
      client,
      {
        email: "  NewUser@Example.com ",
        password: "correct horse",
        confirmPassword: "correct horse",
      },
      { emailRedirectTo: "http://localhost:3000/auth/callback?next=%2Fworkspace" },
    );

    assert.deepEqual(result, { status: "confirmation_required", email: "newuser@example.com" });
    assert.equal(calls.signUp.length, 1);
    const args = calls.signUp[0] as {
      email: string;
      password: string;
      options: { emailRedirectTo: string };
    };
    assert.equal(args.email, "newuser@example.com");
    assert.equal(
      args.options.emailRedirectTo,
      "http://localhost:3000/auth/callback?next=%2Fworkspace",
    );
  });

  it("sign-up succeeds immediately when email confirmation is disabled", async () => {
    const { client } = createFakeAuthClient({
      signUp: async () => ({
        data: { user: { id: "user-1" }, session: { access_token: "token" } },
        error: null,
      }),
    });

    const result = await signUpWithPassword(
      client,
      { email: "user@example.com", password: "correct horse", confirmPassword: "correct horse" },
      { emailRedirectTo: "http://localhost:3000/auth/callback" },
    );

    assert.deepEqual(result, { status: "signed_in" });
  });

  it("sign-up validates email, password length and confirmation mismatch before calling Supabase", async () => {
    const { client, calls } = createFakeAuthClient();

    const badEmail = await signUpWithPassword(
      client,
      { email: "not-an-email", password: "correct horse", confirmPassword: "correct horse" },
      { emailRedirectTo: "http://localhost:3000/auth/callback" },
    );
    assert.equal(badEmail.status, "error");

    const shortPassword = await signUpWithPassword(
      client,
      { email: "a@example.com", password: "short", confirmPassword: "short" },
      { emailRedirectTo: "http://localhost:3000/auth/callback" },
    );
    assert.equal(shortPassword.status, "error");
    assert.match(shortPassword.status === "error" ? shortPassword.message : "", /at least 8/i);

    const mismatch = await signUpWithPassword(
      client,
      { email: "a@example.com", password: "correct horse", confirmPassword: "different horse" },
      { emailRedirectTo: "http://localhost:3000/auth/callback" },
    );
    assert.equal(mismatch.status, "error");
    assert.match(mismatch.status === "error" ? mismatch.message : "", /do not match/i);

    assert.equal(calls.signUp.length, 0);
  });

  it("sign-up maps rate-limit and duplicate-account errors safely", async () => {
    const rateLimited = createFakeAuthClient({
      signUp: async () => ({
        data: { user: null, session: null },
        error: {
          message: "email rate limit exceeded",
          code: "over_email_send_rate_limit",
          status: 429,
        },
      }),
    });
    const rateResult = await signUpWithPassword(
      rateLimited.client,
      { email: "a@example.com", password: "correct horse", confirmPassword: "correct horse" },
      { emailRedirectTo: "http://localhost:3000/auth/callback" },
    );
    assert.equal(rateResult.status, "error");
    assert.match(rateResult.status === "error" ? rateResult.message : "", /too many attempts/i);
    assert.doesNotMatch(
      rateResult.status === "error" ? rateResult.message : "",
      /rate limit exceeded/i,
    );

    const existing = createFakeAuthClient({
      signUp: async () => ({
        data: { user: null, session: null },
        error: { message: "User already registered", code: "user_already_exists", status: 422 },
      }),
    });
    const existingResult = await signUpWithPassword(
      existing.client,
      { email: "a@example.com", password: "correct horse", confirmPassword: "correct horse" },
      { emailRedirectTo: "http://localhost:3000/auth/callback" },
    );
    assert.equal(existingResult.status, "error");
    assert.match(
      existingResult.status === "error" ? existingResult.message : "",
      /may already exist/i,
    );
    assert.doesNotMatch(
      existingResult.status === "error" ? existingResult.message : "",
      /User already registered/i,
    );
  });

  it("sign-in succeeds, normalizes email, and rejects invalid credentials with a generic message", async () => {
    const success = createFakeAuthClient({
      signIn: async () => ({
        data: { user: { id: "user-1" }, session: { access_token: "token" } },
        error: null,
      }),
    });
    const ok = await signInWithPassword(success.client, {
      email: "  User@Example.com ",
      password: "correct horse",
    });
    assert.deepEqual(ok, { status: "signed_in" });
    const args = success.calls.signIn[0] as { email: string; password: string };
    assert.equal(args.email, "user@example.com");

    const failure = createFakeAuthClient({
      signIn: async () => ({
        data: { user: null, session: null },
        error: { message: "Invalid login credentials", code: "invalid_credentials", status: 400 },
      }),
    });
    const bad = await signInWithPassword(failure.client, {
      email: "user@example.com",
      password: "wrong",
    });
    assert.deepEqual(bad, { status: "error", message: "Email or password is incorrect." });

    const unconfirmed = createFakeAuthClient({
      signIn: async () => ({
        data: { user: null, session: null },
        error: { message: "Email not confirmed", code: "email_not_confirmed", status: 400 },
      }),
    });
    const unconfirmedResult = await signInWithPassword(unconfirmed.client, {
      email: "user@example.com",
      password: "correct horse",
    });
    assert.equal(unconfirmedResult.status, "error");
    assert.match(
      unconfirmedResult.status === "error" ? unconfirmedResult.message : "",
      /confirm your email/i,
    );

    const invalid = createFakeAuthClient();
    const missing = await signInWithPassword(invalid.client, {
      email: "user@example.com",
      password: "",
    });
    assert.equal(missing.status, "error");
    assert.equal(invalid.calls.signIn.length, 0);
  });

  it("sign-out calls Supabase auth.signOut and surfaces a safe error on failure", async () => {
    const success = createFakeAuthClient();
    assert.deepEqual(await signOutAuth(success.client), { status: "signed_out" });
    assert.equal(success.calls.signOut, 1);

    const failure = createFakeAuthClient({
      signOut: async () => ({ error: { message: "network error", status: 500 } }),
    });
    const result = await signOutAuth(failure.client);
    assert.equal(result.status, "error");
    assert.doesNotMatch(result.status === "error" ? result.message : "", /network error/i);
  });

  it("getVerifiedIdentity requires verified claims with an authenticated user sub", async () => {
    const valid = createFakeAuthClient({
      getClaims: async () => ({
        data: { claims: { sub: "user-a", role: "authenticated", email: "a@example.com" } },
        error: null,
      }),
    });
    assert.deepEqual(await getVerifiedIdentity(valid.client), {
      userId: "user-a",
      email: "a@example.com",
      claims: { sub: "user-a", role: "authenticated", email: "a@example.com" },
    });
    assert.equal(valid.calls.getClaims, 1);

    const noClaims = createFakeAuthClient({ getClaims: async () => ({ data: null, error: null }) });
    assert.equal(await getVerifiedIdentity(noClaims.client), null);

    const errorResult = createFakeAuthClient({
      getClaims: async () => ({ data: null, error: { message: "invalid JWT" } }),
    });
    assert.equal(await getVerifiedIdentity(errorResult.client), null);

    const wrongRole = createFakeAuthClient({
      getClaims: async () => ({
        data: { claims: { sub: "user-a", role: "service_role" } },
        error: null,
      }),
    });
    assert.equal(await getVerifiedIdentity(wrongRole.client), null);

    const missingSub = createFakeAuthClient({
      getClaims: async () => ({ data: { claims: { role: "authenticated" } }, error: null }),
    });
    assert.equal(await getVerifiedIdentity(missingSub.client), null);

    const thrown = createFakeAuthClient({
      getClaims: async () => {
        throw new Error("boom");
      },
    });
    assert.equal(await getVerifiedIdentity(thrown.client), null);
  });

  it("protected workspace routes redirect unauthenticated users but leave the demo public", () => {
    const unauthenticated = decideRouteAccess({
      pathname: "/workspace",
      search: "",
      hasAuthenticatedUser: false,
    });
    assert.deepEqual(unauthenticated, {
      type: "redirect",
      location: "/sign-in?next=%2Fworkspace",
    });

    const nested = decideRouteAccess({
      pathname: "/workspace/settings",
      search: "?tab=profile",
      hasAuthenticatedUser: false,
    });
    assert.equal(nested.type, "redirect");
    assert.equal(
      nested.type === "redirect" ? nested.location : "",
      `/sign-in?next=${encodeURIComponent("/workspace/settings?tab=profile")}`,
    );

    assert.deepEqual(
      decideRouteAccess({ pathname: "/workspace", search: "", hasAuthenticatedUser: true }),
      { type: "allow" },
    );

    for (const pathname of [
      "/",
      "/requests",
      "/requests/new",
      "/review",
      "/pay/abc123",
      "/sign-in",
      "/sign-up",
    ]) {
      assert.deepEqual(
        decideRouteAccess({ pathname, search: "", hasAuthenticatedUser: false }),
        { type: "allow" },
        `${pathname} should remain publicly reachable`,
      );
    }
  });

  it("sanitizeNextPath rejects open redirects and auth callback loops", () => {
    assert.equal(sanitizeNextPath("/workspace"), "/workspace");
    assert.equal(sanitizeNextPath("/workspace?tab=profile#top"), "/workspace?tab=profile#top");
    assert.equal(sanitizeNextPath(null), "/workspace");
    assert.equal(sanitizeNextPath(""), "/workspace");
    assert.equal(sanitizeNextPath("https://evil.example/workspace"), "/workspace");
    assert.equal(sanitizeNextPath("//evil.example/workspace"), "/workspace");
    assert.equal(sanitizeNextPath("/\\evil.example"), "/workspace");
    assert.equal(sanitizeNextPath("javascript:alert(1)"), "/workspace");
    assert.equal(sanitizeNextPath("/auth/callback?code=x"), "/workspace");
    assert.equal(sanitizeNextPath("/workspace\r\nSet-Cookie: x=1"), "/workspace");
    assert.equal(sanitizeNextPath("relative/path"), "/workspace");
  });

  it("plans email-confirmation callbacks for both code exchange and token_hash flows", () => {
    const codePlan = planAuthCallback(
      new URLSearchParams("code=pkce-code&next=%2Fworkspace%3Ftab%3Dprofile"),
    );
    assert.deepEqual(codePlan, {
      kind: "exchange_code",
      code: "pkce-code",
      next: "/workspace?tab=profile",
    });

    const otpPlan = planAuthCallback(
      new URLSearchParams("token_hash=abc123&type=signup&next=%2Fworkspace"),
    );
    assert.deepEqual(otpPlan, {
      kind: "verify_otp",
      tokenHash: "abc123",
      type: "signup",
      next: "/workspace",
    });

    const errorPlan = planAuthCallback(
      new URLSearchParams("error=access_denied&next=//evil.example"),
    );
    assert.deepEqual(errorPlan, { kind: "error", errorCode: "access_denied", next: "/workspace" });

    const invalidType = planAuthCallback(new URLSearchParams("token_hash=abc&type=not-real"));
    assert.equal(invalidType.kind, "error");
    assert.equal(invalidType.kind === "error" ? invalidType.errorCode : "", "callback_failed");

    const missing = planAuthCallback(new URLSearchParams(""));
    assert.equal(missing.kind, "error");
  });

  it("maps callback errors to fixed messages without reflecting arbitrary input", () => {
    assert.match(getAuthPageMessage({ error: "callback_failed" }) ?? "", /couldn't complete/i);
    assert.match(getAuthPageMessage({ error: "access_denied" }) ?? "", /cancelled/i);
    assert.equal(getAuthPageMessage({ status: "signed_out" }), "You have been signed out.");
    assert.doesNotMatch(
      getAuthPageMessage({ error: "<script>alert(1)</script>" }) ?? "",
      /script/i,
    );
  });

  it("builds safe email confirmation redirect URLs and rejects invalid app URLs", () => {
    assert.equal(normalizeAppUrl("http://localhost:3000/"), "http://localhost:3000");
    assert.equal(normalizeAppUrl("javascript:alert(1)"), null);
    assert.equal(normalizeAppUrl("https://user:pass@example.com"), null);
    assert.equal(
      buildEmailRedirectTo("http://localhost:3000", "https://evil.example"),
      "http://localhost:3000/auth/callback?next=%2Fworkspace",
    );
    assert.equal(
      buildEmailRedirectTo("http://localhost:3000/", "/workspace?tab=profile"),
      "http://localhost:3000/auth/callback?next=%2Fworkspace%3Ftab%3Dprofile",
    );
    assert.equal(buildEmailRedirectTo("not a url", "/workspace"), null);
  });

  it("resend confirmation validates email, calls auth.resend, and maps rate limits", async () => {
    const success = createFakeAuthClient();
    const sent = await resendConfirmationEmail(
      success.client,
      { email: "User@Example.com" },
      { emailRedirectTo: "http://localhost:3000/auth/callback" },
    );
    assert.equal(sent.status, "sent");
    assert.equal(success.calls.resend.length, 1);
    const args = success.calls.resend[0] as {
      type: string;
      email: string;
      options: { emailRedirectTo: string };
    };
    assert.equal(args.type, "signup");
    assert.equal(args.email, "user@example.com");

    const invalid = createFakeAuthClient();
    const rejected = await resendConfirmationEmail(
      invalid.client,
      { email: "bad" },
      { emailRedirectTo: "http://localhost:3000/auth/callback" },
    );
    assert.equal(rejected.status, "error");
    assert.equal(invalid.calls.resend.length, 0);

    const rateLimited = createFakeAuthClient({
      resend: async () => ({
        error: { message: "rate limit", status: 429, code: "over_email_send_rate_limit" },
      }),
    });
    const limited = await resendConfirmationEmail(
      rateLimited.client,
      { email: "user@example.com" },
      { emailRedirectTo: "http://localhost:3000/auth/callback" },
    );
    assert.equal(limited.status, "error");
    assert.match(limited.status === "error" ? limited.message : "", /too many attempts/i);
  });

  it("verifyEmailOtpSchema enforces strict 6-digit numeric tokens, valid email, and allowed types", () => {
    const valid = verifyEmailOtpSchema.safeParse({
      email: "  Merchant@Example.com ",
      token: " 123456 ",
      type: "signup",
    });
    assert.equal(valid.success, true);
    if (valid.success) {
      assert.deepEqual(valid.data, {
        email: "merchant@example.com",
        token: "123456",
        type: "signup",
      });
    }

    const defaultType = verifyEmailOtpSchema.safeParse({
      email: "merchant@example.com",
      token: "004912",
    });
    assert.equal(defaultType.success, true);
    if (defaultType.success) {
      assert.equal(defaultType.data.type, "signup");
    }

    for (const badToken of ["", "12345", "1234567", "12345a", "12 345", "abcdef"]) {
      const parsed = verifyEmailOtpSchema.safeParse({
        email: "merchant@example.com",
        token: badToken,
        type: "signup",
      });
      assert.equal(parsed.success, false, `token "${badToken}" should be rejected`);
    }

    const badEmail = verifyEmailOtpSchema.safeParse({
      email: "not-an-email",
      token: "123456",
      type: "signup",
    });
    assert.equal(badEmail.success, false);

    const badType = verifyEmailOtpSchema.safeParse({
      email: "merchant@example.com",
      token: "123456",
      type: "recovery",
    });
    assert.equal(badType.success, false);
  });

  it("verifyEmailOtp calls auth.verifyOtp on valid input and supports signup and email types", async () => {
    const signupClient = createFakeAuthClient({
      verifyOtp: async () => ({
        data: { user: { id: "user-1" }, session: { access_token: "token" } },
        error: null,
      }),
    });
    const signupResult = await verifyEmailOtp(signupClient.client, {
      email: "  Merchant@Example.com ",
      token: "123456",
      type: "signup",
    });
    assert.deepEqual(signupResult, { status: "verified" });
    assert.equal(signupClient.calls.verifyOtp.length, 1);
    assert.deepEqual(signupClient.calls.verifyOtp[0], {
      email: "merchant@example.com",
      token: "123456",
      type: "signup",
    });

    const emailClient = createFakeAuthClient({
      verifyOtp: async () => ({
        data: { user: { id: "user-2" }, session: { access_token: "token-2" } },
        error: null,
      }),
    });
    const emailResult = await verifyEmailOtp(emailClient.client, {
      email: "user@example.com",
      token: "654321",
      type: "email",
    });
    assert.deepEqual(emailResult, { status: "verified" });
    assert.deepEqual(emailClient.calls.verifyOtp[0], {
      email: "user@example.com",
      token: "654321",
      type: "email",
    });
  });

  it("verifyEmailOtp rejects invalid input before calling Supabase and maps errors safely", async () => {
    const invalidClient = createFakeAuthClient();
    const invalidResult = await verifyEmailOtp(invalidClient.client, {
      email: "user@example.com",
      token: "1234",
      type: "signup",
    });
    assert.equal(invalidResult.status, "error");
    assert.match(invalidResult.status === "error" ? invalidResult.message : "", /6-digit/i);
    assert.equal(invalidClient.calls.verifyOtp.length, 0);

    const expiredClient = createFakeAuthClient({
      verifyOtp: async () => ({
        data: { user: null, session: null },
        error: { message: "Token has expired or is invalid", code: "otp_expired", status: 403 },
      }),
    });
    const expiredResult = await verifyEmailOtp(expiredClient.client, {
      email: "user@example.com",
      token: "123456",
      type: "signup",
    });
    assert.equal(expiredResult.status, "error");
    assert.match(
      expiredResult.status === "error" ? expiredResult.message : "",
      /invalid or has expired/i,
    );
    assert.doesNotMatch(
      expiredResult.status === "error" ? expiredResult.message : "",
      /Token has expired/i,
    );

    const rateLimitedClient = createFakeAuthClient({
      verifyOtp: async () => ({
        data: { user: null, session: null },
        error: {
          message: "For security purposes, you can only request this once every 60 seconds",
          code: "over_request_rate_limit",
          status: 429,
        },
      }),
    });
    const rateResult = await verifyEmailOtp(rateLimitedClient.client, {
      email: "user@example.com",
      token: "123456",
      type: "signup",
    });
    assert.equal(rateResult.status, "error");
    assert.match(rateResult.status === "error" ? rateResult.message : "", /too many attempts/i);
    assert.doesNotMatch(rateResult.status === "error" ? rateResult.message : "", /60 seconds/i);

    const serverErrorClient = createFakeAuthClient({
      verifyOtp: async () => ({
        data: { user: null, session: null },
        error: { message: "internal auth database timeout", status: 500 },
      }),
    });
    const serverErrorResult = await verifyEmailOtp(serverErrorClient.client, {
      email: "user@example.com",
      token: "123456",
      type: "signup",
    });
    assert.equal(serverErrorResult.status, "error");
    assert.doesNotMatch(
      serverErrorResult.status === "error" ? serverErrorResult.message : "",
      /database timeout/i,
    );

    const thrownClient = createFakeAuthClient({
      verifyOtp: async () => {
        throw new Error("raw network failure");
      },
    });
    const thrownResult = await verifyEmailOtp(thrownClient.client, {
      email: "user@example.com",
      token: "123456",
      type: "signup",
    });
    assert.equal(thrownResult.status, "error");
    assert.doesNotMatch(
      thrownResult.status === "error" ? thrownResult.message : "",
      /raw network failure/i,
    );
  });

  it("sanitizeNextPath safely bounds post-OTP Continue destinations", () => {
    assert.equal(sanitizeNextPath("/workspace/receipts"), "/workspace/receipts");
    assert.equal(sanitizeNextPath("/transactions?period=month"), "/transactions?period=month");
    assert.equal(sanitizeNextPath("https://attacker.example/workspace"), "/workspace");
    assert.equal(sanitizeNextPath("//attacker.example"), "/workspace");
    assert.equal(sanitizeNextPath("/auth/callback"), "/workspace");
  });
});
