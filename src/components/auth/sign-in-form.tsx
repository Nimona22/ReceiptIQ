"use client";

import Link from "next/link";
import { useActionState } from "react";
import { signInAction } from "@/app/auth/actions";
import { INITIAL_FORM_STATE } from "@/lib/auth/form-state";

export function SignInForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(signInAction, INITIAL_FORM_STATE);

  return (
    <form action={action} className="auth-form">
      <input type="hidden" name="next" value={next} />

      {state.status === "error" && state.message ? (
        <p className="form-error auth-error" role="alert">
          {state.message}
        </p>
      ) : null}

      <label className="field-label" htmlFor="sign-in-email">
        Email
      </label>
      <input
        id="sign-in-email"
        name="email"
        type="email"
        autoComplete="email"
        required
        maxLength={254}
        className="text-input"
        placeholder="you@example.com"
      />

      <label className="field-label" htmlFor="sign-in-password">
        Password
      </label>
      <input
        id="sign-in-password"
        name="password"
        type="password"
        autoComplete="current-password"
        required
        maxLength={72}
        className="text-input"
        placeholder="Your password"
      />

      <button className="button button-primary button-full auth-submit" type="submit" disabled={pending}>
        {pending ? "Signing in…" : "Sign in"}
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
