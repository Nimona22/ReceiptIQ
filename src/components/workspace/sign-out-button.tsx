"use client";

import { useActionState } from "react";
import { signOutAction } from "@/app/auth/actions";
import { LogOutIcon } from "@/components/icons";
import { INITIAL_FORM_STATE } from "@/lib/auth/form-state";

export function SignOutButton() {
  const [state, action, pending] = useActionState(signOutAction, INITIAL_FORM_STATE);

  return (
    <form action={action} className="sign-out-form">
      {state.status === "error" && state.message ? (
        <span className="form-error sign-out-error" role="alert">
          {state.message}
        </span>
      ) : null}
      <button className="button button-secondary button-sm" type="submit" disabled={pending}>
        <LogOutIcon size={15} aria-hidden="true" />
        {pending ? "Signing out…" : "Sign out"}
      </button>
    </form>
  );
}
