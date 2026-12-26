"use client";

import { useActionState } from "react";
import { onboardMerchantAction, updateMerchantAction } from "@/app/workspace/actions";
import { INITIAL_FORM_STATE } from "@/lib/auth/form-state";

export function MerchantForm({
  mode,
  defaultDisplayName,
  defaultBusinessType,
  submitLabel,
}: {
  mode: "create" | "update";
  defaultDisplayName: string;
  defaultBusinessType: string;
  submitLabel: string;
}) {
  const actionForMode = mode === "create" ? onboardMerchantAction : updateMerchantAction;
  const [state, action, pending] = useActionState(actionForMode, INITIAL_FORM_STATE);

  return (
    <form action={action} className="workspace-form">
      <label className="field-label" htmlFor={`merchant-name-${mode}`}>
        Workspace name
      </label>
      <input
        id={`merchant-name-${mode}`}
        name="displayName"
        type="text"
        defaultValue={defaultDisplayName}
        required
        minLength={2}
        maxLength={100}
        className="text-input"
        placeholder="e.g. Campus Store"
      />

      <label className="field-label" htmlFor={`merchant-type-${mode}`}>
        Business type <span className="optional-label">(optional)</span>
      </label>
      <input
        id={`merchant-type-${mode}`}
        name="businessType"
        type="text"
        defaultValue={defaultBusinessType}
        maxLength={80}
        className="text-input"
        placeholder="e.g. Cafeteria, stationery, printing"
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
