"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import { signInAction } from "@/app/auth/actions";
import { CircleAlertIcon } from "@/components/icons";
import { PasswordInput } from "@/components/ui/password-input";
import { INITIAL_FORM_STATE } from "@/lib/auth/form-state";
import { OtpRingVerifier } from "./otp-ring-verifier";

export function SignInForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(signInAction, INITIAL_FORM_STATE);
  const [email, setEmail] = useState("");
  const [showOtp, setShowOtp] = useState(false);
  const errorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (state.status === "error") errorRef.current?.focus();
  }, [state]);

  if (showOtp) {
    return (
      <div className="auth-otp-panel">
        <div className="auth-otp-panel-header">
          <h2>Verify your email</h2>
          <p>
            Enter the email address you signed up with and the 6-digit confirmation code from your
            inbox.
          </p>
        </div>

        <div className="field">
          <label className="field-label" htmlFor="verify-otp-email">
            Email
          </label>
          <input
            id="verify-otp-email"
            name="email"
            type="email"
            autoComplete="email"
            inputMode="email"
            required
            maxLength={254}
            className="text-input"
            placeholder="you@example.com"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </div>

        <OtpRingVerifier email={email} next={next} type="signup" />

        <p className="auth-switch">
          <button type="button" className="text-link" onClick={() => setShowOtp(false)}>
            Back to password sign in
          </button>
        </p>
      </div>
    );
  }

  return (
    <form action={action} className="auth-form">
      <input type="hidden" name="next" value={next} />

      {state.status === "error" && state.message ? (
        <div className="form-error-banner" role="alert" tabIndex={-1} ref={errorRef}>
          <CircleAlertIcon size={18} aria-hidden="true" />
          <span>{state.message}</span>
        </div>
      ) : null}

      <div className="field">
        <label className="field-label" htmlFor="sign-in-email">
          Email
        </label>
        <input
          id="sign-in-email"
          name="email"
          type="email"
          autoComplete="email"
          inputMode="email"
          required
          maxLength={254}
          className="text-input"
          placeholder="you@example.com"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </div>

      <div className="field">
        <label className="field-label" htmlFor="sign-in-password">
          Password
        </label>
        <PasswordInput
          id="sign-in-password"
          name="password"
          autoComplete="current-password"
          required
          maxLength={72}
          placeholder="Your password"
        />
      </div>

      <button
        className="button button-primary button-full auth-submit"
        type="submit"
        disabled={pending}
      >
        {pending ? "Signing in…" : "Sign in"}
      </button>

      <p className="auth-otp-toggle">
        Have a 6-digit confirmation code?{" "}
        <button type="button" className="text-link" onClick={() => setShowOtp(true)}>
          Verify email
        </button>
      </p>

      <p className="auth-switch">
        New to ReceiptIQ?{" "}
        <Link className="text-link" href={`/sign-up?next=${encodeURIComponent(next)}`}>
          Create an account
        </Link>
      </p>
    </form>
  );
}
