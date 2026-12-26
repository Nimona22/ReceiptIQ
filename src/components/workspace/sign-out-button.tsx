"use client";

import { useActionState } from "react";
import { signOutAction } from "@/app/auth/actions";
import { INITIAL_FORM_STATE } from "@/lib/auth/form-state";

export function SignOutButton() {
  const [state, action, pending] = useActionState(signOutAction, INITIAL_FORM_STATE);

  return (
    <form action={action} className="sign-out-form">
      {state.status === "error" && state.message ? (
        <span className="form-error" role="alert">
          {state.message}
        </span>
      ) : null}
      <button className="button button-secondary" type="submit" disabled={pending}>
        {pending ? "Signing out…" : "Sign out"}
      </button>
    </form>
  );
}
