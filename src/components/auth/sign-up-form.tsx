"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef } from "react";
import { signUpAction } from "@/app/auth/actions";
import { ArrowRightIcon, CircleAlertIcon, MailIcon } from "@/components/icons";
import { PasswordInput } from "@/components/ui/password-input";
import { INITIAL_FORM_STATE } from "@/lib/auth/form-state";
import { ResendConfirmation } from "./resend-confirmation";

export function SignUpForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(signUpAction, INITIAL_FORM_STATE);
  const errorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (state.status === "error") errorRef.current?.focus();
  }, [state]);

  if (state.status === "confirmation_required" && state.email) {
    return (
      <div className="confirmation-panel" role="status">
        <span className="confirmation-icon" aria-hidden="true">
          <MailIcon size={24} />
        </span>
        <p className="eyebrow">One more step</p>
        <h2>Check your email</h2>
        <p>
          We sent a confirmation link to <strong>{state.email}</strong>. Confirm your address, then sign in to access
          your workspace.
        </p>
        {state.message ? <p className="helper-note confirmation-note">{state.message}</p> : null}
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
        <div className="form-error-banner" role="alert" tabIndex={-1} ref={errorRef}>
          <CircleAlertIcon size={18} aria-hidden="true" />
          <span>{state.message}</span>
        </div>
      ) : null}

      <div className="field">
        <label className="field-label" htmlFor="sign-up-email">
          Email
        </label>
        <input
          id="sign-up-email"
          name="email"
          type="email"
          autoComplete="email"
          inputMode="email"
          required
          maxLength={254}
          className="text-input"
          placeholder="you@example.com"
        />
      </div>

      <div className="field">
        <label className="field-label" htmlFor="sign-up-password">
          Password
        </label>
        <PasswordInput
          id="sign-up-password"
          name="password"
          autoComplete="new-password"
          required
          minLength={8}
          maxLength={72}
          placeholder="At least 8 characters"
          describedBy="sign-up-password-hint"
        />
        <p className="field-hint" id="sign-up-password-hint">
          Use at least 8 characters. Pasting from a password manager is welcome.
        </p>
      </div>

      <div className="field">
        <label className="field-label" htmlFor="sign-up-confirm-password">
          Confirm password
        </label>
        <PasswordInput
          id="sign-up-confirm-password"
          name="confirmPassword"
          autoComplete="new-password"
          required
          minLength={8}
          maxLength={72}
          placeholder="Repeat your password"
        />
      </div>

      <button className="button button-primary button-full auth-submit" type="submit" disabled={pending}>
        {pending ? "Creating account…" : "Create account"}
        {pending ? null : <ArrowRightIcon size={16} />}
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
