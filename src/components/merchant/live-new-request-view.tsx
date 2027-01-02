"use client";

import Link from "next/link";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ProgressButton } from "@/components/ui/progress-button";
import { AppShell } from "@/components/app-shell";
import { Engraving } from "@/components/brand";
import { CircleAlertIcon, ReceiptTextIcon } from "@/components/icons";
import { StatusBadge } from "@/components/status-badge";
import { MAX_AMOUNT_BIRR } from "@/lib/demo-domain";
import {
  formatMoneyMinor,
  getApiErrorMessage,
  parseDecimalToMinorUnits,
} from "@/lib/payments/format";
import type { LiveMerchantContext } from "@/lib/payments/server-page";
import type { PaginatedResult, PaymentRequestDTO } from "@/lib/payments/service";

type FieldKey = "description" | "amount";
type FieldErrors = Partial<Record<FieldKey, string>>;

const EXPIRY_LABELS: Record<string, string> = {
  "3": "Link expires in 3 hours",
  "24": "Link expires in 24 hours",
  "72": "Link expires in 3 days",
  never: "Link does not expire",
};

export function LiveNewRequestView({ context }: { context: LiveMerchantContext }) {
  const router = useRouter();
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [expiry, setExpiry] = useState("24");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [pendingCount, setPendingCount] = useState<number | undefined>(undefined);

  const summaryRef = useRef<HTMLDivElement>(null);
  const descriptionRef = useRef<HTMLInputElement>(null);
  const amountRef = useRef<HTMLInputElement>(null);
  const fieldRefs: Record<FieldKey, React.RefObject<HTMLInputElement | null>> = {
    description: descriptionRef,
    amount: amountRef,
  };

  useEffect(() => {
    let active = true;
    fetch("/api/payment-submissions?status=pending_review&page=1&pageSize=1", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((payload: unknown) => {
        if (!active || !payload) return;
        setPendingCount((payload as PaginatedResult<unknown>).total);
      })
      .catch(() => {
        // Non-blocking badge fetch.
      });
    return () => {
      active = false;
    };
  }, []);

  const parsedPreview = parseDecimalToMinorUnits(amount, "ETB");
  const previewAmountMinor = parsedPreview.ok ? parsedPreview.minor : 0;
  const expiryText = EXPIRY_LABELS[expiry] ?? EXPIRY_LABELS["24"];

  const errorEntries = (Object.keys(fieldRefs) as FieldKey[])
    .filter((key) => Boolean(errors[key]))
    .map((key) => ({
      key,
      label: key === "description" ? "Description" : "Amount",
      message: errors[key] as string,
    }));
  const hasErrors = errorEntries.length > 0 || Boolean(formError);

  function focusSummary() {
    window.requestAnimationFrame(() => summaryRef.current?.focus());
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setFormError(null);

    const nextErrors: FieldErrors = {};
    const trimmedDescription = description.trim();
    if (!trimmedDescription) {
      nextErrors.description = "Add a short description for this request.";
    } else if (trimmedDescription.length > 200) {
      nextErrors.description = "Description must be 200 characters or fewer.";
    }

    const parsedAmount = parseDecimalToMinorUnits(amount, "ETB");
    if (!parsedAmount.ok) {
      nextErrors.amount = parsedAmount.message;
    }

    setErrors(nextErrors);
    if (nextErrors.description || nextErrors.amount || !parsedAmount.ok) {
      focusSummary();
      return;
    }

    const expiresAt =
      expiry === "never"
        ? null
        : new Date(Date.now() + Number(expiry) * 60 * 60 * 1000).toISOString();

    setSubmitting(true);
    try {
      const response = await fetch("/api/payment-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          description: trimmedDescription,
          amountMinor: parsedAmount.minor,
          currency: "ETB",
          expiresAt,
        }),
      });
      const payload: unknown = await response.json().catch(() => null);

      if (!response.ok) {
        setFormError(getApiErrorMessage(payload, "We couldn't create the payment request."));
        focusSummary();
        return;
      }

      const created = payload as PaymentRequestDTO;
      router.push(`/requests?created=${encodeURIComponent(created.publicCode)}`);
    } catch {
      setFormError("We couldn't reach the server. Check your connection and try again.");
      focusSummary();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AppShell
      active="requests"
      mode="live"
      merchantName={context.merchant.displayName}
      merchantSubtitle={context.merchant.businessType ?? "Merchant workspace"}
      userName={context.user.displayName ?? context.user.email ?? "Merchant owner"}
      userSubtitle={context.user.email ?? "Signed in"}
      title="Create payment request"
      description="Create a shareable link for a customer to submit a payment reference."
      pendingCount={pendingCount}
    >
      <div className="form-layout">
        <form
          className="panel form-panel"
          onSubmit={handleSubmit}
          noValidate
          aria-labelledby="request-form-title"
        >
          <div className="form-section-title">
            <span className="step-number" aria-hidden="true">
              <ReceiptTextIcon size={18} />
            </span>
            <div>
              <h2 id="request-form-title">Request details</h2>
              <p>Enter a description, amount and expiry.</p>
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
              onChange={(event) => {
                setDescription(event.target.value);
                if (errors.description) setErrors((c) => ({ ...c, description: undefined }));
              }}
              placeholder="e.g. Lunch order · Table 04"
              maxLength={200}
              required
              disabled={submitting}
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
              Amount (ETB)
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
                type="text"
                inputMode="decimal"
                value={amount}
                onChange={(event) => {
                  setAmount(event.target.value);
                  if (errors.amount) setErrors((c) => ({ ...c, amount: undefined }));
                }}
                placeholder="0.00"
                required
                disabled={submitting}
                aria-invalid={errors.amount ? true : undefined}
                aria-describedby={errors.amount ? "amount-hint amount-error" : "amount-hint"}
              />
            </div>
            <p className="field-hint" id="amount-hint">
              Between ETB 0.01 and ETB {MAX_AMOUNT_BIRR.toLocaleString("en-US")}. Stored as exact
              integer minor units.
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
              disabled={submitting}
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
            <ProgressButton
              className="button button-primary"
              type="submit"
              disabled={submitting}
              pending={submitting}
              pendingLabel="Creating…"
            >
              Create request
            </ProgressButton>
          </div>
        </form>

        <aside className="side-help" aria-labelledby="next-steps-title">
          <div className="preview-card voucher-fold" aria-live="polite">
            <Engraving />
            <h2 id="next-steps-title">Customer payment slip preview</h2>
            <strong>{formatMoneyMinor(previewAmountMinor, "ETB")}</strong>
            <p className="preview-desc">{description.trim() || "Your description"}</p>
            <span className="preview-status">
              <StatusBadge status="created" />
            </span>
            <small className="preview-expiry">{expiryText}</small>
          </div>
          <div className="voucher-tear" aria-hidden="true" />
          <div className="side-help-body">
            <h3>After you create the link</h3>
            <ol className="next-steps">
              <li>Share the unguessable customer link with your payer.</li>
              <li>The customer submits their provider and transaction reference.</li>
              <li>Compare the details with your bank or wallet statement before manual review.</li>
            </ol>
          </div>
        </aside>
      </div>
    </AppShell>
  );
}
