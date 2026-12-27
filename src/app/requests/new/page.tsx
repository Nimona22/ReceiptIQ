"use client";

import Link from "next/link";
import { type FormEvent, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ArrowRightIcon, CircleAlertIcon, ReceiptTextIcon } from "@/components/icons";
import { StatusBadge } from "@/components/status-badge";
import { MAX_AMOUNT_BIRR, countAwaitingReview, formatETB } from "@/lib/demo-store";
import { useDemoStore } from "@/lib/use-demo-store";

type FieldKey = "description" | "amount";
type FieldErrors = Partial<Record<FieldKey, string>>;

const EXPIRY_LABELS: Record<string, string> = {
  "3": "Link expires in 3 hours",
  "24": "Link expires in 24 hours",
  "72": "Link expires in 3 days",
  never: "Link does not expire",
};

function validateFields(descriptionValue: string, amountValue: string): FieldErrors {
  const next: FieldErrors = {};
  const trimmed = descriptionValue.trim();
  if (!trimmed) {
    next.description = "Add a short description for this request.";
  } else if (trimmed.length > 100) {
    next.description = "Description must be 100 characters or fewer.";
  }

  const amountTrim = amountValue.trim();
  const amountNumber = Number(amountTrim);
  if (!amountTrim) {
    next.amount = "Enter an amount greater than 0 ETB.";
  } else if (!Number.isFinite(amountNumber)) {
    next.amount = "Enter a valid amount greater than 0 ETB.";
  } else if (amountNumber <= 0) {
    next.amount = "Enter an amount greater than 0 ETB.";
  } else if (!/^\d+(\.\d{1,2})?$/.test(amountTrim)) {
    next.amount = "Enter an amount with up to 2 decimal places.";
  } else if (amountNumber > MAX_AMOUNT_BIRR) {
    next.amount = `Amount must not exceed ${MAX_AMOUNT_BIRR.toLocaleString("en-US")} ETB.`;
  }
  return next;
}

export default function NewRequestPage() {
  const router = useRouter();
  const { store, hydrated, createRequest } = useDemoStore();
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [expiry, setExpiry] = useState("24");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);

  const summaryRef = useRef<HTMLDivElement>(null);
  const descriptionRef = useRef<HTMLInputElement>(null);
  const amountRef = useRef<HTMLInputElement>(null);
  const fieldRefs: Record<FieldKey, React.RefObject<HTMLInputElement | null>> = {
    description: descriptionRef,
    amount: amountRef,
  };

  const errorEntries = (Object.keys(fieldRefs) as FieldKey[])
    .filter((key) => Boolean(errors[key]))
    .map((key) => ({
      key,
      label: key === "description" ? "Description" : "Amount",
      message: errors[key] as string,
    }));
  const hasErrors = errorEntries.length > 0 || Boolean(formError);

  const amountNumber = Number(amount);
  const previewAmountMinor =
    amount.trim() && Number.isFinite(amountNumber) && amountNumber > 0 && amountNumber <= MAX_AMOUNT_BIRR
      ? Math.round(amountNumber * 100)
      : 0;
  const expiryText = EXPIRY_LABELS[expiry] ?? EXPIRY_LABELS["24"];

  function focusSummary() {
    window.requestAnimationFrame(() => summaryRef.current?.focus());
  }

  function handleDescriptionChange(value: string) {
    setDescription(value);
    if (errors.description) setErrors((current) => ({ ...current, description: undefined }));
  }

  function handleAmountChange(value: string) {
    setAmount(value);
    if (errors.amount) setErrors((current) => ({ ...current, amount: undefined }));
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    const nextErrors = validateFields(description, amount);
    setErrors(nextErrors);
    if (nextErrors.description || nextErrors.amount) {
      focusSummary();
      return;
    }

    const result = createRequest({
      description,
      amountBirr: Number(amount),
      expiresInHours: expiry === "never" ? null : Number(expiry),
    });
    if (!result.ok) {
      setFormError(result.message);
      focusSummary();
      return;
    }
    router.push(`/requests?created=${encodeURIComponent(result.request.publicCode)}`);
  }

  return (
    <AppShell
      active="requests"
      title="Create payment request"
      description="Set the amount and share a link with your customer."
      pendingCount={hydrated ? countAwaitingReview(store) : undefined}
    >
      <div className="form-layout">
        <form className="panel form-panel" onSubmit={handleSubmit} noValidate aria-labelledby="request-form-title">
          <div className="form-section-title">
            <span className="step-number" aria-hidden="true">
              <ReceiptTextIcon size={18} />
            </span>
            <div>
              <h2 id="request-form-title">Request details</h2>
              <p>Tell the customer what they&apos;re paying for.</p>
            </div>
          </div>

          {hasErrors ? (
            <div
              className="error-summary"
              role="alert"
              tabIndex={-1}
              ref={summaryRef}
              aria-labelledby="request-error-title"
            >
              <h2 id="request-error-title">
                <CircleAlertIcon size={17} aria-hidden="true" />
                Check the highlighted fields
              </h2>
              <ul>
                {errorEntries.map((entry) => (
                  <li key={entry.key}>
                    <a
                      href={`#${entry.key}`}
                      onClick={(event) => {
                        event.preventDefault();
                        fieldRefs[entry.key].current?.focus();
                      }}
                    >
                      {entry.label}: {entry.message}
                    </a>
                  </li>
                ))}
                {formError ? <li>{formError}</li> : null}
              </ul>
            </div>
          ) : null}

          <div className="field">
            <label className="field-label" htmlFor="description">
              Description
            </label>
            <input
              ref={descriptionRef}
              id="description"
              name="description"
              className="text-input"
              value={description}
              onChange={(event) => handleDescriptionChange(event.target.value)}
              placeholder="e.g. Lunch order · Table 04"
              maxLength={100}
              required
              autoComplete="off"
              aria-invalid={errors.description ? true : undefined}
              aria-describedby={
                errors.description ? "description-hint description-error" : "description-hint"
              }
            />
            <p className="field-hint" id="description-hint">
              Shown to the customer on the payment page.
            </p>
            {errors.description ? (
              <p className="field-error" id="description-error">
                <CircleAlertIcon size={15} aria-hidden="true" />
                <span>{errors.description}</span>
              </p>
            ) : null}
          </div>

          <div className="field">
            <label className="field-label" htmlFor="amount">
              Amount
            </label>
            <div className="input-affix">
              <span className="input-affix-text" aria-hidden="true">
                ETB
              </span>
              <input
                ref={amountRef}
                id="amount"
                name="amount"
                className="text-input input-with-affix"
                type="number"
                inputMode="decimal"
                min="0.01"
                max={MAX_AMOUNT_BIRR}
                step="0.01"
                value={amount}
                onChange={(event) => handleAmountChange(event.target.value)}
                placeholder="0.00"
                required
                aria-invalid={errors.amount ? true : undefined}
                aria-describedby={errors.amount ? "amount-hint amount-error" : "amount-hint"}
              />
            </div>
            <p className="field-hint" id="amount-hint">
              Between ETB 0.01 and ETB 10,000,000. Up to 2 decimal places.
            </p>
            {errors.amount ? (
              <p className="field-error" id="amount-error">
                <CircleAlertIcon size={15} aria-hidden="true" />
                <span>{errors.amount}</span>
              </p>
            ) : null}
          </div>

          <div className="field">
            <label className="field-label" htmlFor="expiry">
              Request expires
            </label>
            <select
              id="expiry"
              name="expiry"
              className="text-input"
              value={expiry}
              onChange={(event) => setExpiry(event.target.value)}
              aria-describedby="expiry-hint"
            >
              <option value="3">In 3 hours</option>
              <option value="24">In 24 hours</option>
              <option value="72">In 3 days</option>
              <option value="never">No expiry</option>
            </select>
            <p className="field-hint" id="expiry-hint">
              After this window the link stops accepting new submissions.
            </p>
          </div>

          <div className="form-actions">
            <Link href="/requests" className="button button-secondary">
              Cancel
            </Link>
            <button className="button button-primary" type="submit">
              Create request
              <ArrowRightIcon size={16} />
            </button>
          </div>
        </form>

        <aside className="side-help" aria-labelledby="next-steps-title">
          <span className="side-help-icon" aria-hidden="true">
            <ReceiptTextIcon size={20} />
          </span>
          <h3 id="next-steps-title">What happens next</h3>
          <ol className="next-steps">
            <li className="next-step">
              <span className="next-step-number" aria-hidden="true">
                1
              </span>
              <div>
                <strong>Share the payment link</strong>
                <p>The customer opens the link in their browser. Sharing it does not move money.</p>
              </div>
            </li>
            <li className="next-step">
              <span className="next-step-number" aria-hidden="true">
                2
              </span>
              <div>
                <strong>Customer pays in their banking app</strong>
                <p>They pay as usual, then submit the transaction reference from their confirmation.</p>
              </div>
            </li>
            <li className="next-step">
              <span className="next-step-number" aria-hidden="true">
                3
              </span>
              <div>
                <strong>You review the reference</strong>
                <p>Check your bank record, then manually confirm or reject it in the review queue.</p>
              </div>
            </li>
          </ol>

          <div className="preview-card" aria-live="polite">
            <small>Request preview</small>
            <strong>{previewAmountMinor ? formatETB(previewAmountMinor) : "ETB 0.00"}</strong>
            <p className="preview-desc">{description.trim() || "Your description"}</p>
            <span className="preview-status">
              <StatusBadge status="created" />
            </span>
            <small className="preview-expiry">{expiryText}</small>
          </div>

          <p className="aside-note">
            Submissions stay pending until you review them. This prototype does not connect to a bank or independently
            verify transfers, and it never asks for banking credentials.
          </p>
        </aside>
      </div>
    </AppShell>
  );
}
