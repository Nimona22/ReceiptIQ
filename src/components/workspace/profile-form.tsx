"use client";

import { useActionState } from "react";
import { saveProfileAction } from "@/app/workspace/actions";
import { INITIAL_FORM_STATE } from "@/lib/auth/form-state";

export function ProfileForm({
  defaultDisplayName,
  submitLabel,
}: {
  defaultDisplayName: string;
  submitLabel: string;
}) {
  const [state, action, pending] = useActionState(saveProfileAction, INITIAL_FORM_STATE);

  return (
    <form action={action} className="workspace-form">
      <label className="field-label" htmlFor="profile-display-name">
        Display name
      </label>
      <input
        id="profile-display-name"
        name="displayName"
        type="text"
        defaultValue={defaultDisplayName}
        required
        maxLength={80}
        className="text-input"
        placeholder="e.g. Campus Store"
      />

      {state.status === "error" && state.message ? (
        <p className="form-error" role="alert">
          {state.message}
        </p>
      ) : null}
      {state.status === "success" && state.message ? (
        <p className="form-success" role="status">
          {state.message}
        </p>
      ) : null}

      <div className="form-actions">
        <button className="button button-primary" type="submit" disabled={pending}>
          {pending ? "Saving…" : submitLabel}
        </button>
      </div>
    </form>
  );
}
