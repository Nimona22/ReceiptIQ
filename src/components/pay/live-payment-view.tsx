"use client";

import Link from "next/link";
import {
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from "react";
import { Brand, Engraving } from "@/components/brand";
import {
  BanIcon,
  CalendarIcon,
  CheckCircleIcon,
  CircleAlertIcon,
  ClockIcon,
  LockIcon,
  ReceiptTextIcon,
  SearchIcon,
  ShieldCheckIcon,
  UserCheckIcon,
  XCircleIcon,
  XIcon,
  type IconComponent,
} from "@/components/icons";
import { ProgressButton } from "@/components/ui/progress-button";
import { SkeletonHandoff } from "@/components/ui/skeleton-handoff";
import { StatusBadge } from "@/components/status-badge";
import { MAX_AMOUNT_BIRR, type RequestStatus } from "@/lib/demo-domain";
import {
  formatLocalDateTime,
  formatMoneyMinor,
  getApiErrorMessage,
  getEffectiveStatus,
  parseDecimalToMinorUnits,
} from "@/lib/payments/format";
import type { EvidenceUploadUrlDTO, PublicPaymentRequestDTO } from "@/lib/payments/service";
import {
  ALLOWED_EVIDENCE_CONTENT_TYPES,
  MAX_EVIDENCE_FILE_SIZE_BYTES,
  type AllowedEvidenceContentType,
} from "@/lib/payments/validation";

type PayFieldKey = "reference" | "amount" | "evidence";
type PayFieldErrors = Partial<Record<PayFieldKey, string>>;
type SubmitStage = "idle" | "uploading" | "submitting";

const PAY_FIELD_LABELS: Record<PayFieldKey, string> = {
  reference: "Transaction reference",
  amount: "Amount paid",
  evidence: "Payment evidence",
};

const ACCEPT_EVIDENCE_TYPES = ALLOWED_EVIDENCE_CONTENT_TYPES.join(",");
const ALLOWED_MIME_SET = new Set<string>(ALLOWED_EVIDENCE_CONTENT_TYPES);

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function generateIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `req-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

function validateEvidenceFile(
  file: File,
): { ok: true; contentType: AllowedEvidenceContentType } | { ok: false; message: string } {
  const normalizedType = file.type.trim().toLowerCase();
  if (!ALLOWED_MIME_SET.has(normalizedType)) {
    return {
      ok: false,
      message: "Only JPEG, PNG, WebP images and PDF files are allowed.",
    };
  }
  if (file.size <= 0) {
    return { ok: false, message: "The selected file is empty." };
  }
  if (file.size > MAX_EVIDENCE_FILE_SIZE_BYTES) {
    return {
      ok: false,
      message: "Evidence file must be 5 MB (5,242,880 bytes) or smaller.",
    };
  }
  return { ok: true, contentType: normalizedType as AllowedEvidenceContentType };
}

function PaymentLoading() {
  return (
    <div className="pay-state" aria-busy="true">
      <span className="sr-only" role="status">
        Loading payment request…
      </span>
      <span className="skeleton skeleton-state-icon skeleton-center" aria-hidden="true" />
      <span className="skeleton skeleton-line skeleton-w-35 skeleton-center" aria-hidden="true" />
      <span className="skeleton skeleton-heading" aria-hidden="true" />
      <span className="skeleton skeleton-line skeleton-center" aria-hidden="true" />
      <span
        className="skeleton skeleton-line skeleton-line-short skeleton-center"
        aria-hidden="true"
      />
      <span className="skeleton skeleton-total" aria-hidden="true" />
    </div>
  );
}

function PayFrame({ children, loading = false }: { children: ReactNode; loading?: boolean }) {
  return (
    <div className="pay-page">
      <a className="skip-link" href="#pay-main">
        Skip to payment content
      </a>
      <header className="pay-topbar">
        <Link href="/" className="pay-brand" aria-label="ReceiptIQ home">
          <Brand tone="dark" size={30} />
        </Link>
        <span className="pay-demo-pill">
          <span className="notice-dot notice-dot-live" aria-hidden="true" />
          Manual review
        </span>
      </header>
      <main id="pay-main" className="pay-main" tabIndex={-1}>
        <SkeletonHandoff
          loading={loading}
          skeleton={<PaymentLoading />}
          label="Loading payment request…"
        >
          {children}
        </SkeletonHandoff>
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
    copy: "A provider-verification status is recorded for this request. No live provider is connected; sandbox simulations do not confirm settlement.",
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
  const [evidenceFile, setEvidenceFile] = useState<File | null>(null);
  const [evidenceType, setEvidenceType] = useState<AllowedEvidenceContentType | null>(null);
  const [errors, setErrors] = useState<PayFieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitStage, setSubmitStage] = useState<SubmitStage>("idle");
  const [submittedMinor, setSubmittedMinor] = useState<number | null>(null);
  const [submittedMessage, setSubmittedMessage] = useState<string | null>(null);
  const [submittedWithEvidence, setSubmittedWithEvidence] = useState(false);

  const submitting = submitStage !== "idle";

  const idempotencyKeyRef = useRef<string | null>(null);
  const uploadedEvidenceRef = useRef<{ file: File; objectPath: string } | null>(null);
  const summaryRef = useRef<HTMLDivElement>(null);
  const referenceRef = useRef<HTMLInputElement>(null);
  const amountRef = useRef<HTMLInputElement>(null);
  const evidenceRef = useRef<HTMLInputElement>(null);
  const fieldRefs: Record<PayFieldKey, RefObject<HTMLInputElement | null>> = {
    reference: referenceRef,
    amount: amountRef,
    evidence: evidenceRef,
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

  if (loading) return <PayFrame loading>{null}</PayFrame>;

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
            Uploaded screenshots or receipts are evidence only and do not prove bank settlement.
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
            {request.merchantDisplayName} will compare this reference
            {submittedWithEvidence ? " and attached evidence" : ""} with their payment records. Keep
            your payment receipt until they confirm.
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

  const effectiveStatus = getEffectiveStatus(request.status as RequestStatus, request.expiresAt);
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

  function resetAttemptKey() {
    idempotencyKeyRef.current = null;
  }

  function clearFieldError(key: PayFieldKey) {
    setFormError(null);
    if (errors[key]) setErrors((current) => ({ ...current, [key]: undefined }));
  }

  function clearEvidenceSelection() {
    setEvidenceFile(null);
    setEvidenceType(null);
    uploadedEvidenceRef.current = null;
    resetAttemptKey();
    clearFieldError("evidence");
    if (evidenceRef.current) evidenceRef.current.value = "";
  }

  function handleEvidenceChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    uploadedEvidenceRef.current = null;
    resetAttemptKey();
    setFormError(null);

    if (!file) {
      setEvidenceFile(null);
      setEvidenceType(null);
      clearFieldError("evidence");
      return;
    }

    const validation = validateEvidenceFile(file);
    if (!validation.ok) {
      setEvidenceFile(null);
      setEvidenceType(null);
      event.target.value = "";
      setErrors((current) => ({ ...current, evidence: validation.message }));
      return;
    }

    setEvidenceFile(file);
    setEvidenceType(validation.contentType);
    clearFieldError("evidence");
  }

  async function uploadEvidence(
    file: File,
    contentType: AllowedEvidenceContentType,
  ): Promise<string | null> {
    if (uploadedEvidenceRef.current?.file === file) {
      return uploadedEvidenceRef.current.objectPath;
    }

    const urlResponse = await fetch(
      `/api/public/payment-requests/${encodeURIComponent(code)}/evidence-upload-url`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contentType,
          fileSizeBytes: file.size,
        }),
      },
    );
    const urlPayload: unknown = await urlResponse.json().catch(() => null);

    if (!urlResponse.ok) {
      const retryAfter = urlResponse.headers.get("Retry-After");
      const fallback =
        urlResponse.status === 503
          ? "Evidence uploads aren't available right now. Remove the file to submit your reference without an attachment, or try again later."
          : urlResponse.status === 429
            ? `Too many upload attempts. Please wait ${retryAfter ?? "a moment"} seconds and try again.`
            : "We couldn't prepare your evidence upload. Remove the file to submit without an attachment, or try again.";
      const message =
        urlResponse.status === 503 ? fallback : getApiErrorMessage(urlPayload, fallback);
      setErrors((current) => ({ ...current, evidence: message }));
      focusSummary();
      return null;
    }

    const uploadTarget = urlPayload as EvidenceUploadUrlDTO;
    if (!uploadTarget.signedUrl || !uploadTarget.objectPath) {
      setErrors((current) => ({
        ...current,
        evidence:
          "We couldn't prepare your evidence upload. Remove the file to submit without an attachment, or try again.",
      }));
      focusSummary();
      return null;
    }

    const uploadResponse = await fetch(uploadTarget.signedUrl, {
      method: "PUT",
      headers: {
        "Content-Type": contentType,
        "x-upsert": "false",
      },
      body: file,
    });

    if (!uploadResponse.ok) {
      setErrors((current) => ({
        ...current,
        evidence:
          "Uploading your file failed. Retry, or remove the file to submit your reference without an attachment.",
      }));
      focusSummary();
      return null;
    }

    uploadedEvidenceRef.current = { file, objectPath: uploadTarget.objectPath };
    return uploadTarget.objectPath;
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
    if (evidenceFile && !evidenceType) {
      const check = validateEvidenceFile(evidenceFile);
      if (!check.ok) nextErrors.evidence = check.message;
    }

    setErrors(nextErrors);
    if (nextErrors.reference || nextErrors.amount || nextErrors.evidence || !parsedAmount.ok) {
      focusSummary();
      return;
    }

    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = generateIdempotencyKey();
    }
    const attemptKey = idempotencyKeyRef.current;

    let evidenceObjectPath: string | null = null;
    if (evidenceFile && evidenceType) {
      setSubmitStage("uploading");
      try {
        evidenceObjectPath = await uploadEvidence(evidenceFile, evidenceType);
      } catch {
        setErrors((current) => ({
          ...current,
          evidence:
            "We couldn't upload your file. Check your connection and retry, or remove the file to submit without an attachment.",
        }));
        focusSummary();
        evidenceObjectPath = null;
      }

      if (!evidenceObjectPath) {
        setSubmitStage("idle");
        return;
      }
    }

    setSubmitStage("submitting");
    try {
      const response = await fetch(
        `/api/public/payment-requests/${encodeURIComponent(code)}/submissions`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": attemptKey,
          },
          body: JSON.stringify({
            providerName,
            transactionReference: reference.trim(),
            submittedAmountMinor: parsedAmount.minor,
            currency: request.currency,
            evidenceObjectPath,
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
      idempotencyKeyRef.current = null;
      uploadedEvidenceRef.current = null;
      setSubmittedWithEvidence(evidenceObjectPath !== null);
      setSubmittedMinor(parsedAmount.minor);
      setSubmittedMessage(data.message ?? null);
    } catch {
      setFormError("We couldn't reach the server. Check your connection and try again.");
      focusSummary();
    } finally {
      setSubmitStage("idle");
    }
  }

  const referenceDescribedBy = errors.reference
    ? "pay-reference-hint pay-reference-error"
    : "pay-reference-hint";
  const amountDescribedBy = errors.amount ? "pay-amount-hint pay-amount-error" : "pay-amount-hint";
  const evidenceDescribedBy = errors.evidence
    ? "pay-evidence-hint pay-evidence-error"
    : "pay-evidence-hint";

  const buttonLabel =
    submitStage === "uploading"
      ? "Uploading evidence…"
      : submitStage === "submitting"
        ? "Submitting…"
        : "Submit payment reference";

  return (
    <PayFrame>
      <div className="pay-layout">
        <div className="pay-grid">
          <section className="pay-summary voucher-fold" aria-labelledby="pay-request-title">
            <Engraving />
            <div className="pay-summary-meta">
              <h1 id="pay-request-title">{request.description}</h1>
            </div>
            <strong className="pay-amount">
              {formatMoneyMinor(request.amountMinor, request.currency)}
            </strong>
            <p>Requested by {request.merchantDisplayName}</p>
            {request.expiresAt ? (
              <p className="field-hint">Expires {formatLocalDateTime(request.expiresAt)}</p>
            ) : null}
          </section>
          <div className="voucher-tear" aria-hidden="true" />

          <section className="pay-form-panel" aria-labelledby="pay-form-title">
            <h2 id="pay-form-title">Payment reference</h2>
            <p className="pay-form-intro">
              Submit the reference from your payment receipt. Submissions and uploaded receipts go
              to manual review and are not proof of bank settlement.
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
                  onChange={(event) => {
                    setProviderName(event.target.value);
                    resetAttemptKey();
                  }}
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
                    resetAttemptKey();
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
                      resetAttemptKey();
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
                  Enter an amount up to {MAX_AMOUNT_BIRR.toLocaleString("en-US")} {request.currency}
                  .
                </p>
                {errors.amount ? (
                  <p className="field-error" id="pay-amount-error">
                    <CircleAlertIcon size={15} aria-hidden="true" />
                    <span>{errors.amount}</span>
                  </p>
                ) : null}
              </div>

              <div className="field">
                <label className="field-label" htmlFor="pay-evidence">
                  Receipt or screenshot
                  <span className="field-optional">Optional</span>
                </label>
                <input
                  ref={evidenceRef}
                  id="pay-evidence"
                  name="evidence"
                  type="file"
                  className="text-input evidence-file-input"
                  accept={ACCEPT_EVIDENCE_TYPES}
                  onChange={handleEvidenceChange}
                  disabled={submitting}
                  aria-invalid={errors.evidence ? true : undefined}
                  aria-describedby={evidenceDescribedBy}
                />
                {evidenceFile ? (
                  <div className="evidence-file-summary">
                    <span className="evidence-file-meta">
                      <ReceiptTextIcon size={15} aria-hidden="true" />
                      <span className="evidence-file-name">{evidenceFile.name}</span>
                      <span className="evidence-file-size">
                        {formatFileSize(evidenceFile.size)}
                      </span>
                    </span>
                    <button
                      type="button"
                      className="text-button"
                      onClick={clearEvidenceSelection}
                      disabled={submitting}
                    >
                      <XIcon size={14} aria-hidden="true" />
                      Remove
                    </button>
                  </div>
                ) : null}
                <p className="field-hint" id="pay-evidence-hint">
                  JPEG, PNG, WebP, or PDF up to 5 MB. Uploading a receipt or screenshot is not proof
                  of bank settlement.
                </p>
                {errors.evidence ? (
                  <p className="field-error" id="pay-evidence-error">
                    <CircleAlertIcon size={15} aria-hidden="true" />
                    <span>{errors.evidence}</span>
                  </p>
                ) : null}
              </div>

              <ProgressButton
                type="submit"
                className="button button-primary button-full"
                disabled={submitting}
                pending={submitting}
                pendingLabel={buttonLabel}
                stageLabels={["Uploading evidence…", "Submitting…"]}
              >
                Submit payment reference
              </ProgressButton>
            </form>

            <p className="pay-footnote">
              <LockIcon size={13} aria-hidden="true" />
              <span>Never share banking passwords, PINs, one-time codes or card details.</span>
            </p>
          </section>
        </div>
      </div>
    </PayFrame>
  );
}
