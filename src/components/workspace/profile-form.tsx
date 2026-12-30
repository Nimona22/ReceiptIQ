"use client";

import { useActionState } from "react";
import { saveProfileAction } from "@/app/workspace/actions";
import { CircleAlertIcon, CheckCircleIcon } from "@/components/icons";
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
      <div className="field">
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
          placeholder="Your name"
          aria-describedby="display-help"
          autoComplete="name"
        />
        <p id="display-help" className="field-hint">
          Shown on your account. You can change it at any time.
        </p>
      </div>

      {state.status === "error" && state.message ? (
        <p className="form-error form-feedback-line" role="alert">
          <CircleAlertIcon size={15} aria-hidden="true" />
          <span>{state.message}</span>
        </p>
      ) : null}
      {state.status === "success" && state.message ? (
        <p className="form-success form-feedback-line" role="status">
          <CheckCircleIcon size={15} aria-hidden="true" />
          <span>{state.message}</span>
        </p>
      ) : null}

      <div className="form-actions">
        <button className="button button-forest" type="submit" disabled={pending}>
          {pending ? "Saving…" : submitLabel}
        </button>
      </div>
    </form>
  );
}
