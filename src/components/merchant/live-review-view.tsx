"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { focusLinkedReview } from "./focus-linked-review";
import { AppShell } from "@/components/app-shell";
import {
  CheckCircleIcon,
  CircleAlertIcon,
  ClockIcon,
  CopyIcon,
  ShieldCheckIcon,
  TriangleAlertIcon,
  UserCheckIcon,
  XCircleIcon,
} from "@/components/icons";
import { StatusBadge } from "@/components/status-badge";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Toast } from "@/components/ui/toast";
import {
  formatLocalDateTime,
  formatMoneyMinor,
  getApiErrorMessage,
} from "@/lib/payments/format";
import type { LiveMerchantContext } from "@/lib/payments/server-page";
import type { EnrichedPaymentSubmissionDTO, PaginatedResult } from "@/lib/payments/service";

type PendingAction = {
  type: "confirm" | "reject";
  submission: EnrichedPaymentSubmissionDTO;
};

function ReviewCardSkeleton() {
  return (
    <div className="panel review-card" aria-hidden="true">
      <div className="review-card-top">
        <span className="skeleton skeleton-line skeleton-w-50" />
        <span className="skeleton skeleton-pill" />
      </div>
      <span className="skeleton skeleton-stat skeleton-w-45" />
      <span className="skeleton skeleton-block" />
      <span className="skeleton skeleton-line" />
      <span className="skeleton skeleton-line skeleton-line-short" />
    </div>
  );
}

export function LiveReviewView({ context }: { context: LiveMerchantContext }) {
  const [pending, setPending] = useState<EnrichedPaymentSubmissionDTO[]>([]);
  const [reviewed, setReviewed] = useState<EnrichedPaymentSubmissionDTO[]>([]);
  const [pendingTotal, setPendingTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [messages, setMessages] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);

  const listRef = useRef<HTMLElement>(null);
  const reasonRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [pendingRes, submittedRes, confirmedRes, verifiedRes, rejectedRes] = await Promise.all([
        fetch("/api/payment-submissions?status=pending_review&page=1&pageSize=50", {
          cache: "no-store",
        }),
        fetch("/api/payment-submissions?status=submitted&page=1&pageSize=50", {
          cache: "no-store",
        }),
        fetch("/api/payment-submissions?status=manually_confirmed&page=1&pageSize=25", {
          cache: "no-store",
        }),
        fetch("/api/payment-submissions?status=verified&page=1&pageSize=25", {
          cache: "no-store",
        }),
        fetch("/api/payment-submissions?status=rejected&page=1&pageSize=25", {
          cache: "no-store",
        }),
      ]);

      const [pendingJson, submittedJson, confirmedJson, verifiedJson, rejectedJson] =
        await Promise.all([
          pendingRes.json().catch(() => null),
          submittedRes.json().catch(() => null),
          confirmedRes.json().catch(() => null),
          verifiedRes.json().catch(() => null),
          rejectedRes.json().catch(() => null),
        ]);

      const failed = [
        { res: pendingRes, json: pendingJson },
        { res: submittedRes, json: submittedJson },
        { res: confirmedRes, json: confirmedJson },
        { res: verifiedRes, json: verifiedJson },
        { res: rejectedRes, json: rejectedJson },
      ].find((item) => !item.res.ok);

      if (failed) {
        setLoadError(getApiErrorMessage(failed.json, "We couldn't load the review queue."));
        return;
      }

      const pendingPage = pendingJson as PaginatedResult<EnrichedPaymentSubmissionDTO>;
      const submittedPage = submittedJson as PaginatedResult<EnrichedPaymentSubmissionDTO>;
      const confirmedPage = confirmedJson as PaginatedResult<EnrichedPaymentSubmissionDTO>;
      const verifiedPage = verifiedJson as PaginatedResult<EnrichedPaymentSubmissionDTO>;
      const rejectedPage = rejectedJson as PaginatedResult<EnrichedPaymentSubmissionDTO>;

      const combinedPending = [...pendingPage.items, ...submittedPage.items].sort(
        (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
      );
      const combinedReviewed = [
        ...confirmedPage.items,
        ...verifiedPage.items,
        ...rejectedPage.items,
      ].sort(
        (a, b) =>
          Date.parse(b.reviewedAt ?? b.createdAt) - Date.parse(a.reviewedAt ?? a.createdAt),
      );

      setPending(combinedPending);
      setPendingTotal(pendingPage.total + submittedPage.total);
      setReviewed(combinedReviewed);
    } catch {
      setLoadError("We couldn't reach the server. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function removeMessage(id: string) {
    setMessages((current) => {
      if (!(id in current)) return current;
      const next = { ...current };
      delete next[id];
      return next;
    });
  }

  function removeReason(id: string) {
    setReasons((current) => {
      if (!(id in current)) return current;
      const next = { ...current };
      delete next[id];
      return next;
    });
  }

  function requestReject(submission: EnrichedPaymentSubmissionDTO) {
    setFeedback(null);
    const reason = (reasons[submission.id] ?? "").trim();
    if (!reason) {
      setMessages((current) => ({
        ...current,
        [submission.id]: "Add a reason before rejecting this submission.",
      }));
      window.requestAnimationFrame(() => reasonRefs.current[submission.id]?.focus());
      return;
    }
    removeMessage(submission.id);
    setPendingAction({ type: "reject", submission });
  }

  async function handleDialogConfirm() {
    if (!pendingAction || submitting) return;
    const { type, submission } = pendingAction;
    const trimmedReason = (reasons[submission.id] ?? "").trim();
    const decision = type === "confirm" ? "manually_confirmed" : "rejected";

    setSubmitting(true);
    try {
      const response = await fetch(
        `/api/payment-submissions/${encodeURIComponent(submission.id)}/review`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            decision,
            reason: trimmedReason || null,
          }),
        },
      );
      const payload: unknown = await response.json().catch(() => null);

      if (!response.ok) {
        const message = getApiErrorMessage(payload, "We couldn't record your review decision.");
        setFeedback(message);
        setMessages((current) => ({ ...current, [submission.id]: message }));
        setPendingAction(null);
        return;
      }

      setFeedback(null);
      removeMessage(submission.id);
      removeReason(submission.id);
      const amountText = formatMoneyMinor(
        submission.submittedAmountMinor ?? submission.paymentRequest.amountMinor,
        submission.currency ?? submission.paymentRequest.currency,
      );
      if (type === "confirm") {
        setToast(
          `Manually confirmed ${amountText}. This is a manual record, not bank verification.`,
        );
      } else {
        setToast("Submission rejected and added to review history.");
      }
      setPendingAction(null);
      await load();
      window.setTimeout(() => listRef.current?.focus(), 80);
    } catch {
      setFeedback("We couldn't reach the server. Check your connection and try again.");
      setPendingAction(null);
    } finally {
      setSubmitting(false);
    }
  }

  async function copyReference(reference: string) {
    try {
      await navigator.clipboard.writeText(reference);
      setToast(`Copied reference ${reference}.`);
    } catch {
      window.prompt("Copy this transaction reference:", reference);
    }
  }

  const dialogIsReject = pendingAction?.type === "reject";

  return (
    <AppShell
      active="review"
      mode="live"
      merchantName={context.merchant.displayName}
      merchantSubtitle={context.merchant.businessType ?? "Merchant workspace"}
      userName={context.user.displayName ?? context.user.email ?? "Merchant owner"}
      userSubtitle={context.user.email ?? "Signed in"}
      title="Review queue"
      description="Check the reference and amount against your own records before recording income."
      pendingCount={loading ? undefined : pendingTotal}
    >
      <p className="review-banner" role="status">
        <ClockIcon size={18} />
        {loading ? "Loading review queue…" : `${pendingTotal} awaiting review`}
      </p>

      {loadError ? (
        <div className="form-error-banner review-feedback" role="alert">
          <CircleAlertIcon size={18} aria-hidden="true" />
          <span className="review-feedback-text">{loadError}</span>
          <button type="button" className="text-button" onClick={() => void load()}>
            Retry
          </button>
        </div>
      ) : null}

      {feedback ? (
        <div className="form-error-banner review-feedback" role="alert">
          <CircleAlertIcon size={18} aria-hidden="true" />
          <span className="review-feedback-text">{feedback}</span>
          <button type="button" className="text-button" onClick={() => setFeedback(null)}>
            Dismiss
          </button>
        </div>
      ) : null}

      <section
        ref={listRef}
        className="review-pending"
        aria-labelledby="pending-heading"
        tabIndex={-1}
      >
        <h2 id="pending-heading" className="sr-only">
          Pending submissions
        </h2>

        {loading ? (
          <div className="review-grid" aria-hidden="true">
            <ReviewCardSkeleton />
            <ReviewCardSkeleton />
          </div>
        ) : pending.length ? (
          <div className="review-grid">
            {pending.map((submission) => {
              const submittedMinor = submission.submittedAmountMinor;
              const submittedCurrency = submission.currency ?? submission.paymentRequest.currency;
              const amountMatches =
                submittedMinor !== null &&
                submittedMinor === submission.paymentRequest.amountMinor &&
                submittedCurrency === submission.paymentRequest.currency;
              const message = messages[submission.id];
              const titleId = `review-title-${submission.id}`;
              const matchNoteId = `match-note-${submission.id}`;
              const reasonId = `reason-${submission.id}`;
              const reasonHintId = `reason-hint-${submission.id}`;
              const reasonErrorId = `reason-error-${submission.id}`;

              return (
                <article
                  ref={focusLinkedReview}
                  tabIndex={-1}
                  className="panel review-card"
                  id={`submission-${submission.id}`}
                  key={submission.id}
                  aria-labelledby={titleId}
                >
                  <div className="review-card-top">
                    <div className="review-card-heading">
                      <h2 id={titleId}>{submission.paymentRequest.description}</h2>
                    </div>
                    <StatusBadge status={submission.status} />
                  </div>

                  <div className="review-details">
                    <div className="review-amount">
                      {submittedMinor !== null
                        ? formatMoneyMinor(submittedMinor, submittedCurrency)
                        : "—"}
                      <small>Submitted amount</small>
                    </div>

                    <dl className="detail-grid">
                      <div>
                        <dt>Provider</dt>
                        <dd>{submission.providerName ?? "—"}</dd>
                      </div>
                      <div>
                        <dt>Request amount</dt>
                        <dd>
                          {formatMoneyMinor(
                            submission.paymentRequest.amountMinor,
                            submission.paymentRequest.currency,
                          )}
                        </dd>
                      </div>
                      <div>
                        <dt>Transaction reference</dt>
                        <dd>
                          {submission.transactionReference ? (
                            <span className="reference-row">
                              <span className="reference-value">
                                {submission.transactionReference}
                              </span>
                              <button
                                type="button"
                                className="icon-button-sm"
                                aria-label={`Copy transaction reference ${submission.transactionReference}`}
                                onClick={() => copyReference(submission.transactionReference!)}
                              >
                                <CopyIcon size={14} />
                              </button>
                            </span>
                          ) : (
                            "—"
                          )}
                        </dd>
                      </div>
                      <div>
                        <dt>Submitted</dt>
                        <dd>
                          <time dateTime={submission.createdAt}>
                            {formatLocalDateTime(submission.createdAt)}
                          </time>
                        </dd>
                      </div>
                    </dl>

                    <div
                      className={amountMatches ? "match-note good" : "match-note warning"}
                      id={matchNoteId}
                      role="note"
                    >
                      {amountMatches ? (
                        <CheckCircleIcon size={16} aria-hidden="true" />
                      ) : (
                        <TriangleAlertIcon size={16} aria-hidden="true" />
                      )}
                      <span>
                        {amountMatches
                          ? "Submitted amount and currency match the request."
                          : `Amount or currency mismatch: this request is for ${formatMoneyMinor(submission.paymentRequest.amountMinor, submission.paymentRequest.currency)}. Do not confirm until resolved.`}
                      </span>
                    </div>
                  </div>

                  <div className="review-decision">
                    <div className="field review-reason-field">
                      <label className="field-label" htmlFor={reasonId}>
                        Rejection reason
                        <span className="field-optional">Required only to reject</span>
                      </label>
                      <input
                        ref={(element) => {
                          reasonRefs.current[submission.id] = element;
                        }}
                        id={reasonId}
                        className="text-input"
                        value={reasons[submission.id] ?? ""}
                        onChange={(event) => {
                          const value = event.target.value;
                          setReasons((current) => ({ ...current, [submission.id]: value }));
                          removeMessage(submission.id);
                        }}
                        placeholder="e.g. No matching credit received"
                        maxLength={300}
                        autoComplete="off"
                        aria-invalid={message ? true : undefined}
                        aria-describedby={
                          message ? `${reasonHintId} ${reasonErrorId}` : reasonHintId
                        }
                      />
                      <p className="field-hint" id={reasonHintId}>
                        The reason is recorded in the audit trail when you reject a submission.
                      </p>
                      {message ? (
                        <p className="field-error" id={reasonErrorId} role="alert">
                          <CircleAlertIcon size={15} aria-hidden="true" />
                          <span>{message}</span>
                        </p>
                      ) : null}
                    </div>

                    <div className="review-actions">
                      <button
                        type="button"
                        className="button button-danger"
                        disabled={submitting}
                        onClick={() => requestReject(submission)}
                      >
                        <XCircleIcon size={16} />
                        Reject
                      </button>
                      <button
                        type="button"
                        className="button button-forest"
                        disabled={!amountMatches || submitting}
                        aria-describedby={matchNoteId}
                        onClick={() => setPendingAction({ type: "confirm", submission })}
                      >
                        <UserCheckIcon size={16} />
                        Manually confirm
                      </button>
                    </div>

                    <p className="review-disclaimer">
                      <ShieldCheckIcon size={15} aria-hidden="true" />
                      <span>
                        Manual confirmation records human review only. Only a trusted payment
                        provider can mark a payment verified.
                      </span>
                    </p>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="panel">
            <EmptyState
              icon={CheckCircleIcon}
              tone="success"
              title="No pending submissions"
              description="New customer submissions will appear here for manual review."
              action={
                <Link href="/requests" className="button button-secondary">
                  View payment requests
                </Link>
              }
            />
          </div>
        )}
      </section>

      {!loading && reviewed.length ? (
        <section className="panel reviewed-panel" aria-labelledby="reviewed-heading">
          <div className="panel-heading">
            <div>
              <h2 id="reviewed-heading">Reviewed submissions</h2>
              <p>
                {reviewed.length} reviewed {reviewed.length === 1 ? "record" : "records"}. Manual
                confirmation is distinct from provider verification.
              </p>
            </div>
          </div>
          <div className="table-wrap">
            <table className="data-table responsive-table">
              <caption className="sr-only">Previously reviewed submissions</caption>
              <thead>
                <tr>
                  <th scope="col">Request</th>
                  <th scope="col">Provider</th>
                  <th scope="col">Reference</th>
                  <th scope="col" className="money">
                    Amount
                  </th>
                  <th scope="col">Status</th>
                  <th scope="col">Review note</th>
                </tr>
              </thead>
              <tbody>
                {reviewed.map((submission) => (
                  <tr key={submission.id}>
                    <td className="cell-primary" data-label="Request">
                      <strong>{submission.paymentRequest.description}</strong>
                      <small>
                        Reviewed{" "}
                        <time dateTime={submission.reviewedAt ?? submission.createdAt}>
                          {formatLocalDateTime(submission.reviewedAt ?? submission.createdAt)}
                        </time>
                      </small>
                    </td>
                    <td data-label="Provider">{submission.providerName ?? "—"}</td>
                    <td data-label="Reference">
                      <span className="reference-value">
                        {submission.transactionReference ?? "—"}
                      </span>
                    </td>
                    <td className="money" data-label="Amount">
                      {formatMoneyMinor(
                        submission.submittedAmountMinor ?? submission.paymentRequest.amountMinor,
                        submission.currency ?? submission.paymentRequest.currency,
                      )}
                    </td>
                    <td data-label="Status">
                      <StatusBadge status={submission.status} />
                    </td>
                    <td className="review-reason-cell" data-label="Review note">
                      {submission.reviewReason || "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      <ConfirmDialog
        open={pendingAction !== null}
        title={dialogIsReject ? "Reject this submission?" : "Manually confirm this payment?"}
        description={
          dialogIsReject
            ? "The customer's reference will be marked rejected. The rejection reason is saved in the audit trail."
            : "Only continue after you have compared the reference and amount with your own records."
        }
        confirmLabel={
          submitting
            ? "Saving…"
            : dialogIsReject
              ? "Reject submission"
              : "Record manual confirmation"
        }
        tone={dialogIsReject ? "danger" : "primary"}
        icon={dialogIsReject ? <XCircleIcon size={22} /> : <UserCheckIcon size={22} />}
        onConfirm={() => void handleDialogConfirm()}
        onCancel={() => {
          if (!submitting) setPendingAction(null);
        }}
      >
        {pendingAction ? (
          <>
            <p className="dialog-detail">
              <strong>{pendingAction.submission.paymentRequest.description}</strong>
              <br />
              {pendingAction.submission.providerName ?? "Unknown provider"}
              <br />
              <span className="reference-value">
                {pendingAction.submission.transactionReference ?? "—"}
              </span>{" "}
              ·{" "}
              {formatMoneyMinor(
                pendingAction.submission.submittedAmountMinor ??
                  pendingAction.submission.paymentRequest.amountMinor,
                pendingAction.submission.currency ??
                  pendingAction.submission.paymentRequest.currency,
              )}
            </p>
            {dialogIsReject ? (
              <p className="dialog-detail">
                <strong>Reason:</strong> {reasons[pendingAction.submission.id]?.trim()}
              </p>
            ) : (
              <p className="dialog-warning">
                <TriangleAlertIcon size={16} aria-hidden="true" />
                <span>
                  This records your manual review as <strong>Manually confirmed</strong>. It does
                  not mark the payment as provider-verified.
                </span>
              </p>
            )}
          </>
        ) : null}
      </ConfirmDialog>

      <Toast message={toast} onDismiss={() => setToast(null)} />
    </AppShell>
  );
}
