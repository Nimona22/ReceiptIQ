"use client";

import Link from "next/link";
import { type FormEvent, type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import { Brand, Engraving } from "@/components/brand";
import {
  ArrowRightIcon,
  BanIcon,
  CalendarIcon,
  CheckCircleIcon,
  CircleAlertIcon,
  ClockIcon,
  LockIcon,
  SearchIcon,
  ShieldCheckIcon,
  UserCheckIcon,
  XCircleIcon,
  type IconComponent,
} from "@/components/icons";
import { StatusBadge } from "@/components/status-badge";
import { MAX_AMOUNT_BIRR, type RequestStatus } from "@/lib/demo-domain";
import {
  formatLocalDateTime,
  formatMoneyMinor,
  getApiErrorMessage,
  getEffectiveStatus,
  parseDecimalToMinorUnits,
} from "@/lib/payments/format";
import type { PublicPaymentRequestDTO } from "@/lib/payments/service";

type PayFieldKey = "reference" | "amount";
type PayFieldErrors = Partial<Record<PayFieldKey, string>>;

const PAY_FIELD_LABELS: Record<PayFieldKey, string> = {
  reference: "Transaction reference",
  amount: "Amount paid",
};

function PayFrame({ children }: { children: ReactNode }) {
  return (
    <div className="pay-page">
      <a className="skip-link" href="#pay-main">
        Skip to payment content
      </a>
      <header className="pay-topbar">
        <Link href="/" className="pay-brand" aria-label="ReceiptIQ home">
          <Brand tone="dark" size={30} />
        </Link>
        <span className="pay-demo-pill">Manual review</span>
      </header>
      <main id="pay-main" className="pay-main" tabIndex={-1}>
        {children}
      </main>
    </div>
  );
}

const closedStateContent: Record<
  Exclude<RequestStatus, "created" | "submitted" | "pending_review">,
  { heading: string; copy: string; tone: string; icon: IconComponent }
> = {
  expired: {
    heading: "This request has expired",
    copy: "The expiry window for this payment request has passed. Ask the merchant for a new link before submitting a reference.",
    tone: "warning",
    icon: CalendarIcon,
  },
  manually_confirmed: {
    heading: "This request is already closed",
    copy: "The merchant has already manually confirmed a payment for this request. This is a manual record, not bank verification.",
    tone: "success",
    icon: UserCheckIcon,
  },
  verified: {
    heading: "This request is already closed",
    copy: "This payment request has been verified by an authorized payment provider.",
    tone: "info",
    icon: ShieldCheckIcon,
  },
  rejected: {
    heading: "This request has been closed",
    copy: "A previous submission for this request was rejected. Contact the merchant if you need a new payment link.",
    tone: "danger",
    icon: XCircleIcon,
  },
  cancelled: {
    heading: "This request was cancelled",
    copy: "The merchant cancelled this payment request. No further references can be submitted.",
    tone: "neutral",
    icon: BanIcon,
  },
};

export function LivePaymentView({ code }: { code: string }) {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<{ status: number; message: string } | null>(null);
  const [request, setRequest] = useState<PublicPaymentRequestDTO | null>(null);

  const [providerName, setProviderName] = useState("Telebirr");
  const [reference, setReference] = useState("");
  const [amount, setAmount] = useState("");
  const [errors, setErrors] = useState<PayFieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submittedMinor, setSubmittedMinor] = useState<number | null>(null);
  const [submittedMessage, setSubmittedMessage] = useState<string | null>(null);

  const summaryRef = useRef<HTMLDivElement>(null);
  const referenceRef = useRef<HTMLInputElement>(null);
  const amountRef = useRef<HTMLInputElement>(null);
  const fieldRefs: Record<PayFieldKey, RefObject<HTMLInputElement | null>> = {
    reference: referenceRef,
    amount: amountRef,
  };

  useEffect(() => {
    let active = true;

    async function load() {
      setLoading(true);
      setLoadError(null);
      try {
        const response = await fetch(`/api/public/payment-requests/${encodeURIComponent(code)}`, {
          cache: "no-store",
        });
        const payload: unknown = await response.json().catch(() => null);
        if (!active) return;

        if (!response.ok) {
          const retryAfter = response.headers.get("Retry-After");
          const defaultMessage =
            response.status === 404
              ? "This payment request could not be found."
              : response.status === 429
                ? `Too many requests. Please wait ${retryAfter ?? "a moment"} seconds and try again.`
                : "We couldn't load this payment request right now.";
          setLoadError({
            status: response.status,
            message: getApiErrorMessage(payload, defaultMessage),
          });
          setRequest(null);
          return;
        }

        setRequest(payload as PublicPaymentRequestDTO);
      } catch {
        if (!active) return;
        setLoadError({
          status: 500,
          message: "We couldn't reach the server. Check your connection and try again.",
        });
      } finally {
        if (active) setLoading(false);
      }
    }

    void load();
    return () => {
      active = false;
    };
  }, [code]);

  if (loading) {
    return (
      <PayFrame>
        <div className="pay-state" aria-busy="true">
          <span className="sr-only" role="status">
            Loading payment request…
          </span>
          <span className="skeleton skeleton-state-icon skeleton-center" aria-hidden="true" />
          <span className="skeleton skeleton-line skeleton-w-35 skeleton-center" aria-hidden="true" />
          <span className="skeleton skeleton-heading" aria-hidden="true" />
          <span className="skeleton skeleton-line skeleton-center" aria-hidden="true" />
          <span className="skeleton skeleton-line skeleton-line-short skeleton-center" aria-hidden="true" />
          <span className="skeleton skeleton-total" aria-hidden="true" />
        </div>
      </PayFrame>
    );
  }

  if (loadError || !request) {
    const isRateLimited = loadError?.status === 429;
    return (
      <PayFrame>
        <div className="pay-state" role="alert">
          <span
            className={`pay-state-icon ${isRateLimited ? "warning" : "neutral"}`}
            aria-hidden="true"
          >
            {isRateLimited ? <ClockIcon size={26} /> : <SearchIcon size={26} />}
          </span>
          <h1>{isRateLimited ? "Too many requests" : "Payment request not found"}</h1>
          <p>{loadError?.message ?? "This link may be invalid or no longer available."}</p>
          <div className="pay-state-actions">
            <Link href="/" className="button button-secondary">
              Go to ReceiptIQ
            </Link>
          </div>
        </div>
      </PayFrame>
    );
  }

  if (submittedMinor !== null) {
    return (
      <PayFrame>
        <div className="pay-state" role="status">
          <span className="pay-state-icon success" aria-hidden="true">
            <CheckCircleIcon size={28} />
          </span>
          <h1>Reference submitted</h1>
          <p>
            {submittedMessage ??
              "Your transaction reference has been recorded and is awaiting merchant review."}{" "}
            This does not mean the payment has been independently verified.
          </p>
          <div className="pay-total">
            <small>Submitted amount</small>
            <strong>{formatMoneyMinor(submittedMinor, request.currency)}</strong>
            <span>{request.description}</span>
          </div>
          <div className="pay-state-status">
            <StatusBadge status="pending_review" />
          </div>
          <p className="pay-state-note">
            {request.merchantDisplayName} will compare this reference with their payment records.
            Keep your payment receipt until they confirm.
          </p>
          <div className="pay-state-actions">
            <Link href="/" className="button button-secondary">
              Back to ReceiptIQ
            </Link>
          </div>
        </div>
      </PayFrame>
    );
  }

  const effectiveStatus = getEffectiveStatus(
    request.status as RequestStatus,
    request.expiresAt,
  );
  const alreadyPending = effectiveStatus === "pending_review" || effectiveStatus === "submitted";
  const isClosed =
    effectiveStatus === "expired" ||
    effectiveStatus === "manually_confirmed" ||
    effectiveStatus === "verified" ||
    effectiveStatus === "rejected" ||
    effectiveStatus === "cancelled";

  if (isClosed || alreadyPending) {
    const closedContent = isClosed
      ? closedStateContent[effectiveStatus as keyof typeof closedStateContent]
      : {
          heading: "Already awaiting review",
          copy: "A transaction reference has already been submitted for this request and is awaiting merchant review.",
          tone: "warning",
          icon: ClockIcon,
        };
    const StateIcon = closedContent.icon;
    const stateStatus: RequestStatus = isClosed ? effectiveStatus : "pending_review";

    return (
      <PayFrame>
        <div className="pay-state">
          <span className={`pay-state-icon ${closedContent.tone}`} aria-hidden="true">
            <StateIcon size={26} />
          </span>
          <h1>{closedContent.heading}</h1>
          <p>{closedContent.copy}</p>
          <div className="pay-total">
            <small>{request.description}</small>
            <strong>{formatMoneyMinor(request.amountMinor, request.currency)}</strong>
          </div>
          <div className="pay-state-status">
            <StatusBadge status={stateStatus} />
          </div>
          <p className="pay-state-note">
            {isClosed
              ? "Ask the merchant if you need a new payment link."
              : "Wait for the merchant to review your existing submission before sending another reference."}
          </p>
          <div className="pay-state-actions">
            <Link href="/" className="button button-secondary">
              Back to ReceiptIQ
            </Link>
          </div>
        </div>
      </PayFrame>
    );
  }

  const errorEntries = (Object.keys(fieldRefs) as PayFieldKey[])
    .filter((key) => Boolean(errors[key]))
    .map((key) => ({ key, label: PAY_FIELD_LABELS[key], message: errors[key] as string }));
  const hasErrors = errorEntries.length > 0 || Boolean(formError);

  function focusSummary() {
    window.requestAnimationFrame(() => summaryRef.current?.focus());
  }

  function clearFieldError(key: PayFieldKey) {
    setFormError(null);
    if (errors[key]) setErrors((current) => ({ ...current, [key]: undefined }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!request || submitting) return;
    setFormError(null);

    const nextErrors: PayFieldErrors = {};
    if (!reference.trim()) {
      nextErrors.reference = "Enter the transaction reference from your payment confirmation.";
    }
    const parsedAmount = parseDecimalToMinorUnits(amount, request.currency);
    if (!parsedAmount.ok) {
      nextErrors.amount = parsedAmount.message;
    }

    setErrors(nextErrors);
    if (nextErrors.reference || nextErrors.amount || !parsedAmount.ok) {
      focusSummary();
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch(
        `/api/public/payment-requests/${encodeURIComponent(code)}/submissions`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            providerName,
            transactionReference: reference.trim(),
            submittedAmountMinor: parsedAmount.minor,
            currency: request.currency,
            evidenceObjectPath: null,
          }),
        },
      );
      const payload: unknown = await response.json().catch(() => null);

      if (!response.ok) {
        const retryAfter = response.headers.get("Retry-After");
        const fallback =
          response.status === 409
            ? "That transaction reference has already been submitted."
            : response.status === 429
              ? `Too many attempts. Please wait ${retryAfter ?? "a moment"} seconds and try again.`
              : "We couldn't submit your payment reference. Please check your details and try again.";
        const message = getApiErrorMessage(payload, fallback);
        if (response.status === 409 && /reference/i.test(message)) {
          setErrors({ reference: message });
        } else {
          setFormError(message);
        }
        focusSummary();
        return;
      }

      const data = payload as { message?: string };
      setSubmittedMinor(parsedAmount.minor);
      setSubmittedMessage(data.message ?? null);
    } catch {
      setFormError("We couldn't reach the server. Check your connection and try again.");
      focusSummary();
    } finally {
      setSubmitting(false);
    }
  }

  const referenceDescribedBy = errors.reference
    ? "pay-reference-hint pay-reference-error"
    : "pay-reference-hint";
  const amountDescribedBy = errors.amount ? "pay-amount-hint pay-amount-error" : "pay-amount-hint";

  return (
    <PayFrame>
      <div className="pay-layout">
        <div className="pay-grid">
          <section className="pay-summary" aria-labelledby="pay-request-title">
            <Engraving />
            <h1 id="pay-request-title">{request.description}</h1>
            <strong className="pay-amount">
              {formatMoneyMinor(request.amountMinor, request.currency)}
            </strong>
            <p>Requested by {request.merchantDisplayName}</p>
            {request.expiresAt ? (
              <p className="field-hint">Expires {formatLocalDateTime(request.expiresAt)}</p>
            ) : null}
          </section>

          <section className="pay-form-panel" aria-labelledby="pay-form-title">
            <h2 id="pay-form-title">Payment reference</h2>
            <p className="pay-form-intro">
              Submit the reference from your payment receipt. Submissions go to manual review and
              do not prove payment settled.
            </p>

            <form className="customer-form" onSubmit={handleSubmit} noValidate>
              {hasErrors ? (
                <div
                  className="error-summary"
                  role="alert"
                  tabIndex={-1}
                  ref={summaryRef}
                  aria-labelledby="pay-error-title"
                >
                  <h2 id="pay-error-title">
                    <CircleAlertIcon size={17} aria-hidden="true" />
                    Check the highlighted fields
                  </h2>
                  <ul>
                    {errorEntries.map((entry) => (
                      <li key={entry.key}>
                        <a
                          href={`#pay-${entry.key}`}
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
                <label className="field-label" htmlFor="pay-provider">
                  Payment provider
                </label>
                <select
                  id="pay-provider"
                  name="providerName"
                  className="text-input"
                  value={providerName}
                  onChange={(event) => setProviderName(event.target.value)}
                  disabled={submitting}
                >
                  <option>Telebirr</option>
                  <option>CBE Birr</option>
                  <option>Commercial Bank of Ethiopia</option>
                  <option>Other bank</option>
                </select>
              </div>

              <div className="field">
                <label className="field-label" htmlFor="pay-reference">
                  Transaction reference
                </label>
                <input
                  ref={referenceRef}
                  id="pay-reference"
                  name="transactionReference"
                  className="text-input"
                  value={reference}
                  onChange={(event) => {
                    setReference(event.target.value);
                    clearFieldError("reference");
                  }}
                  placeholder="e.g. TX-2026-48291"
                  maxLength={120}
                  required
                  disabled={submitting}
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  aria-invalid={errors.reference ? true : undefined}
                  aria-describedby={referenceDescribedBy}
                />
                <p className="field-hint" id="pay-reference-hint">
                  Enter the reference shown on your payment receipt or SMS.
                </p>
                {errors.reference ? (
                  <p className="field-error" id="pay-reference-error">
                    <CircleAlertIcon size={15} aria-hidden="true" />
                    <span>{errors.reference}</span>
                  </p>
                ) : null}
              </div>

              <div className="field">
                <label className="field-label" htmlFor="pay-amount">
                  Amount paid ({request.currency})
                </label>
                <div className="input-affix">
                  <span className="input-affix-text" aria-hidden="true">
                    {request.currency}
                  </span>
                  <input
                    ref={amountRef}
                    id="pay-amount"
                    name="amount"
                    className="text-input input-with-affix"
                    type="text"
                    inputMode="decimal"
                    value={amount}
                    onChange={(event) => {
                      setAmount(event.target.value);
                      clearFieldError("amount");
                    }}
                    placeholder={(request.amountMinor / 100).toFixed(2)}
                    required
                    disabled={submitting}
                    aria-invalid={errors.amount ? true : undefined}
                    aria-describedby={amountDescribedBy}
                  />
                </div>
                <p className="sr-only" id="pay-amount-hint">
                  Enter an amount up to {MAX_AMOUNT_BIRR.toLocaleString("en-US")} {request.currency}.
                </p>
                {errors.amount ? (
                  <p className="field-error" id="pay-amount-error">
                    <CircleAlertIcon size={15} aria-hidden="true" />
                    <span>{errors.amount}</span>
                  </p>
                ) : null}
              </div>

              <button
                type="submit"
                className="button button-primary button-full"
                disabled={submitting}
              >
                {submitting ? "Submitting…" : "Submit payment reference"}
                <ArrowRightIcon size={16} />
              </button>
            </form>

            <p className="pay-footnote">
              <LockIcon size={13} aria-hidden="true" />
              <span>
                Never share banking passwords, PINs, one-time codes or card details.
              </span>
            </p>
          </section>
        </div>
      </div>
    </PayFrame>
  );
}
