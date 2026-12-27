"use client";

import { useActionState } from "react";
import { onboardMerchantAction, updateMerchantAction } from "@/app/workspace/actions";
import { CircleAlertIcon, CheckCircleIcon } from "@/components/icons";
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
      <div className="field">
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
      </div>

      <div className="field">
        <label className="field-label" htmlFor={`merchant-type-${mode}`}>
          Business type
          <span className="field-optional">Optional</span>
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
        <button className="button button-primary" type="submit" disabled={pending}>
          {pending ? "Saving…" : submitLabel}
        </button>
      </div>
    </form>
  );
}
