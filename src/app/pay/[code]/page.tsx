"use client";

import Link from "next/link";
import { type FormEvent, type ReactNode, type RefObject, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { Brand } from "@/components/brand";
import {
  ArrowRightIcon,
  BanIcon,
  CalendarIcon,
  CheckCircleIcon,
  CircleAlertIcon,
  ClockIcon,
  LockIcon,
  ReceiptTextIcon,
  SearchIcon,
  ShieldCheckIcon,
  TriangleAlertIcon,
  UserCheckIcon,
  XCircleIcon,
  type IconComponent,
} from "@/components/icons";
import { StatusBadge } from "@/components/status-badge";
import {
  MAX_AMOUNT_BIRR,
  formatETB,
  getEffectiveRequestStatus,
  hasActiveSubmission,
  type RequestStatus,
} from "@/lib/demo-store";
import { useDemoStore } from "@/lib/use-demo-store";

type PayFieldKey = "name" | "reference" | "amount";
type PayFieldErrors = Partial<Record<PayFieldKey, string>>;

const PAY_FIELD_LABELS: Record<PayFieldKey, string> = {
  name: "Your name",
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
        <span className="pay-demo-pill">Browser-local demo</span>
      </header>
      <main id="pay-main" className="pay-main" tabIndex={-1}>
        {children}
      </main>
    </div>
  );
}

function validatePaymentFields(nameValue: string, referenceValue: string, amountValue: string): PayFieldErrors {
  const next: PayFieldErrors = {};
  if (!nameValue.trim()) next.name = "Enter your name.";
  if (!referenceValue.trim()) next.reference = "Enter the transaction reference from your payment confirmation.";

  const amountTrim = amountValue.trim();
  const amountNumber = Number(amountTrim);
  if (!amountTrim) {
    next.amount = "Enter the amount you paid.";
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

export default function CustomerPaymentPage() {
  const params = useParams<{ code: string }>();
  const code = params.code;
  const { store, hydrated, submitPayment } = useDemoStore();
  const request = store.requests.find((item) => item.publicCode === code);

  const [name, setName] = useState("");
  const [provider, setProvider] = useState("Telebirr");
  const [reference, setReference] = useState("");
  const [amount, setAmount] = useState("");
  const [errors, setErrors] = useState<PayFieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  const summaryRef = useRef<HTMLDivElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const referenceRef = useRef<HTMLInputElement>(null);
  const amountRef = useRef<HTMLInputElement>(null);
  const fieldRefs: Record<PayFieldKey, RefObject<HTMLInputElement | null>> = {
    name: nameRef,
    reference: referenceRef,
    amount: amountRef,
  };

  if (!hydrated) {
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

  if (!request) {
    return (
      <PayFrame>
        <div className="pay-state">
          <span className="pay-state-icon neutral" aria-hidden="true">
            <SearchIcon size={26} />
          </span>
          <p className="eyebrow">Payment request</p>
          <h1>Payment request not found</h1>
          <p>This link may be invalid, or its demo records aren&apos;t stored in this browser.</p>
          <p className="pay-state-note">Demo records are saved only in the browser where they were created.</p>
          <div className="pay-state-actions">
            <Link href="/" className="button button-secondary">
              Go to ReceiptIQ
            </Link>
          </div>
        </div>
      </PayFrame>
    );
  }

  if (submitted) {
    return (
      <PayFrame>
        <div className="pay-state">
          <span className="pay-state-icon success" aria-hidden="true">
            <CheckCircleIcon size={28} />
          </span>
          <p className="eyebrow">Submission received</p>
          <h1>Reference sent for merchant review</h1>
          <p>
            Your transaction reference has been recorded. This does not mean the payment has been independently
            verified.
          </p>
          <div className="pay-total">
            <small>Submitted amount</small>
            <strong>{formatETB(Math.round(Number(amount) * 100))}</strong>
            <span>{request.description}</span>
          </div>
          <div className="pay-state-status">
            <StatusBadge status="pending_review" />
          </div>
          <p className="pay-state-note">
            The merchant will compare this reference with their payment records. Keep your payment receipt until they
            confirm.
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

  const effectiveStatus = getEffectiveRequestStatus(request);
  const alreadyPending =
    effectiveStatus === "pending_review" || effectiveStatus === "submitted" || hasActiveSubmission(request);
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
          heading: "Submission already pending review",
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
          <p className="eyebrow">Payment request · Campus Store</p>
          <h1>{closedContent.heading}</h1>
          <p>{closedContent.copy}</p>
          <div className="pay-total">
            <small>{request.description}</small>
            <strong>{formatETB(request.amountMinor)}</strong>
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

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    const nextErrors = validatePaymentFields(name, reference, amount);
    setErrors(nextErrors);
    if (nextErrors.name || nextErrors.reference || nextErrors.amount) {
      focusSummary();
      return;
    }
    const result = submitPayment({
      publicCode: code,
      customerName: name,
      provider,
      transactionReference: reference,
      amountBirr: Number(amount),
    });
    if (!result.ok) {
      if (result.message.toLowerCase().includes("reference")) {
        setErrors({ reference: result.message });
      } else {
        setFormError(result.message);
      }
      focusSummary();
      return;
    }
    setSubmitted(true);
  }

  const nameDescribedBy = errors.name ? "pay-name-hint pay-name-error" : "pay-name-hint";
  const referenceDescribedBy = errors.reference
    ? "pay-reference-hint pay-reference-error"
    : "pay-reference-hint";
  const amountDescribedBy = errors.amount ? "pay-amount-hint pay-amount-error" : "pay-amount-hint";

  return (
    <PayFrame>
      <div className="pay-layout">
        <div className="pay-grid">
          <section className="pay-summary" aria-labelledby="pay-request-title">
            <p className="eyebrow">Payment request · Campus Store</p>
            <h1 id="pay-request-title">{request.description}</h1>
            <div className="pay-amount">
              <small>Amount requested</small>
              <strong>{formatETB(request.amountMinor)}</strong>
            </div>
            <ol className="pay-steps">
              <li className="pay-step">
                <span className="pay-step-number" aria-hidden="true">
                  1
                </span>
                <div>
                  <strong>Pay in your banking app</strong>
                  <span>Send {formatETB(request.amountMinor)} using your usual banking app.</span>
                </div>
              </li>
              <li className="pay-step">
                <span className="pay-step-number" aria-hidden="true">
                  2
                </span>
                <div>
                  <strong>Find your transaction reference</strong>
                  <span>It appears on your payment confirmation SMS or receipt.</span>
                </div>
              </li>
              <li className="pay-step">
                <span className="pay-step-number" aria-hidden="true">
                  3
                </span>
                <div>
                  <strong>Submit it here</strong>
                  <span>The merchant checks it manually before recording your payment.</span>
                </div>
              </li>
            </ol>
            <p className="pay-safety">
              <LockIcon size={16} aria-hidden="true" />
              <span>ReceiptIQ never asks for your banking password, PIN, one-time code, or card details.</span>
            </p>
          </section>

          <section className="pay-form-panel" aria-labelledby="pay-form-title">
            <h2 id="pay-form-title">Submit your payment reference</h2>
            <p className="pay-form-intro">
              Already paid? Enter the details from your payment confirmation so the merchant can review it.
            </p>
            <p className="pay-warning">
              <TriangleAlertIcon size={17} aria-hidden="true" />
              <span>
                <strong>A reference is not automatic verification.</strong> The merchant checks it manually. A
                screenshot or reference is never proof of settlement on its own.
              </span>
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
                <label className="field-label" htmlFor="pay-name">
                  Your name
                </label>
                <input
                  ref={nameRef}
                  id="pay-name"
                  name="customerName"
                  className="text-input"
                  value={name}
                  onChange={(event) => {
                    setName(event.target.value);
                    clearFieldError("name");
                  }}
                  placeholder="Enter your name"
                  autoComplete="name"
                  maxLength={80}
                  required
                  aria-invalid={errors.name ? true : undefined}
                  aria-describedby={nameDescribedBy}
                />
                <p className="field-hint" id="pay-name-hint">
                  The name the merchant should expect from the payment.
                </p>
                {errors.name ? (
                  <p className="field-error" id="pay-name-error">
                    <CircleAlertIcon size={15} aria-hidden="true" />
                    <span>{errors.name}</span>
                  </p>
                ) : null}
              </div>

              <div className="field">
                <label className="field-label" htmlFor="pay-provider">
                  Payment provider
                </label>
                <select
                  id="pay-provider"
                  name="provider"
                  className="text-input"
                  value={provider}
                  onChange={(event) => setProvider(event.target.value)}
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
                  placeholder="Enter the reference shown by your bank"
                  maxLength={120}
                  required
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  aria-invalid={errors.reference ? true : undefined}
                  aria-describedby={referenceDescribedBy}
                />
                <p className="field-hint" id="pay-reference-hint">
                  Usually letters and numbers, shown on your payment confirmation.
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
                  Amount paid
                </label>
                <div className="input-affix">
                  <span className="input-affix-text" aria-hidden="true">
                    ETB
                  </span>
                  <input
                    ref={amountRef}
                    id="pay-amount"
                    name="amount"
                    className="text-input input-with-affix"
                    type="number"
                    inputMode="decimal"
                    min="0.01"
                    max={MAX_AMOUNT_BIRR}
                    step="0.01"
                    value={amount}
                    onChange={(event) => {
                      setAmount(event.target.value);
                      clearFieldError("amount");
                    }}
                    placeholder={String(request.amountMinor / 100)}
                    required
                    aria-invalid={errors.amount ? true : undefined}
                    aria-describedby={amountDescribedBy}
                  />
                </div>
                <p className="field-hint" id="pay-amount-hint">
                  Enter the exact amount shown on your payment confirmation.
                </p>
                {errors.amount ? (
                  <p className="field-error" id="pay-amount-error">
                    <CircleAlertIcon size={15} aria-hidden="true" />
                    <span>{errors.amount}</span>
                  </p>
                ) : null}
              </div>

              <button type="submit" className="button button-primary button-full">
                Submit payment reference
                <ArrowRightIcon size={16} />
              </button>
            </form>

            <p className="pay-footnote">
              <LockIcon size={13} aria-hidden="true" />
              Browser-local demo · No banking credentials requested
            </p>
          </section>
        </div>
      </div>
    </PayFrame>
  );
}
