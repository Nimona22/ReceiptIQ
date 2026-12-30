"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef } from "react";
import { signInAction } from "@/app/auth/actions";
import { ArrowRightIcon, CircleAlertIcon } from "@/components/icons";
import { PasswordInput } from "@/components/ui/password-input";
import { INITIAL_FORM_STATE } from "@/lib/auth/form-state";

export function SignInForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(signInAction, INITIAL_FORM_STATE);
  const errorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (state.status === "error") errorRef.current?.focus();
  }, [state]);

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
        {pending ? null : <ArrowRightIcon size={16} />}
      </button>

      <p className="auth-switch">
        New to ReceiptIQ?{" "}
        <Link className="text-link" href={`/sign-up?next=${encodeURIComponent(next)}`}>
          Create an account
        </Link>
      </p>
    </form>
  );
}
