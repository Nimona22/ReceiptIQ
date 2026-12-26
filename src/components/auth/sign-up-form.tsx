"use client";

import Link from "next/link";
import { useActionState } from "react";
import { signUpAction } from "@/app/auth/actions";
import { INITIAL_FORM_STATE } from "@/lib/auth/form-state";
import { ResendConfirmation } from "./resend-confirmation";

export function SignUpForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(signUpAction, INITIAL_FORM_STATE);

  if (state.status === "confirmation_required" && state.email) {
    return (
      <div className="confirmation-panel" role="status">
        <span className="success-mark">✉</span>
        <h2>Check your email</h2>
        <p>
          We sent a confirmation link to <strong>{state.email}</strong>. Confirm your address, then sign in to access
          your workspace.
        </p>
        {state.message ? <p className="helper-note">{state.message}</p> : null}
        <ResendConfirmation email={state.email} next={next} />
        <p className="auth-switch">
          Already confirmed?{" "}
          <Link className="text-link" href={`/sign-in?next=${encodeURIComponent(next)}`}>
            Sign in
          </Link>
        </p>
      </div>
    );
  }

  return (
    <form action={action} className="auth-form">
      <input type="hidden" name="next" value={next} />

      {state.status === "error" && state.message ? (
        <p className="form-error auth-error" role="alert">
          {state.message}
        </p>
      ) : null}

      <label className="field-label" htmlFor="sign-up-email">
        Email
      </label>
      <input
        id="sign-up-email"
        name="email"
        type="email"
        autoComplete="email"
        required
        maxLength={254}
        className="text-input"
        placeholder="you@example.com"
      />

      <label className="field-label" htmlFor="sign-up-password">
        Password
      </label>
      <input
        id="sign-up-password"
        name="password"
        type="password"
        autoComplete="new-password"
        required
        minLength={8}
        maxLength={72}
        className="text-input"
        placeholder="At least 8 characters"
      />

      <label className="field-label" htmlFor="sign-up-confirm-password">
        Confirm password
      </label>
      <input
        id="sign-up-confirm-password"
        name="confirmPassword"
        type="password"
        autoComplete="new-password"
        required
        minLength={8}
        maxLength={72}
        className="text-input"
        placeholder="Repeat your password"
      />

      <button className="button button-primary button-full auth-submit" type="submit" disabled={pending}>
        {pending ? "Creating account…" : "Create account"}
      </button>

      <p className="auth-switch">
        Already have an account?{" "}
        <Link className="text-link" href={`/sign-in?next=${encodeURIComponent(next)}`}>
          Sign in
        </Link>
      </p>
    </form>
  );
}
