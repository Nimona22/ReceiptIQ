"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import { SkeletonHandoff } from "@/components/ui/skeleton-handoff";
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
  countAwaitingReview,
  formatDate,
  formatETB,
  getEffectiveRequestStatus,
  type PaymentRequest,
  type PaymentSubmission,
} from "@/lib/demo-store";
import { useDemoStore } from "@/lib/use-demo-store";

type PendingAction = {
  type: "confirm" | "reject";
  request: PaymentRequest;
  submission: PaymentSubmission;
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

export function DemoReviewView() {
  const { store, hydrated, reviewSubmission } = useDemoStore();
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [messages, setMessages] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);

  const listRef = useRef<HTMLElement>(null);
  const reasonRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const pending = store.requests.flatMap((request) => {
    const effectiveStatus = getEffectiveRequestStatus(request);
    if (
      effectiveStatus === "manually_confirmed" ||
      effectiveStatus === "verified" ||
      effectiveStatus === "rejected" ||
      effectiveStatus === "cancelled"
    ) {
      return [];
    }
    return request.submissions
      .filter(
        (submission) => submission.status === "pending_review" || submission.status === "submitted",
      )
      .map((submission) => ({ request, submission }));
  });

  const reviewed = store.requests
    .flatMap((request) =>
      request.submissions
        .filter(
          (submission) =>
            submission.status === "manually_confirmed" ||
            submission.status === "verified" ||
            submission.status === "rejected",
        )
        .map((submission) => ({ request, submission })),
    )
    .sort((a, b) => {
      const aTime = new Date(a.submission.reviewedAt ?? a.submission.createdAt).getTime();
      const bTime = new Date(b.submission.reviewedAt ?? b.submission.createdAt).getTime();
      return bTime - aTime;
    });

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

  function requestReject(request: PaymentRequest, submission: PaymentSubmission) {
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
    setPendingAction({ type: "reject", request, submission });
  }

  function handleDialogConfirm() {
    if (!pendingAction) return;
    const { type, submission } = pendingAction;
    const result =
      type === "confirm"
        ? reviewSubmission(submission.id, "manually_confirmed")
        : reviewSubmission(submission.id, "rejected", reasons[submission.id]);

    if (result.ok) {
      setFeedback(null);
      removeMessage(submission.id);
      removeReason(submission.id);
      if (type === "confirm") {
        setToast(
          `Manually confirmed ${formatETB(submission.amountMinor)} from ${submission.customerName}. This is a manual record, not bank verification.`,
        );
      } else {
        setToast(
          `Rejected the submission from ${submission.customerName}. It was added to review history.`,
        );
      }
      setPendingAction(null);
      window.setTimeout(() => listRef.current?.focus(), 80);
    } else {
      setFeedback(result.message);
      setMessages((current) => ({ ...current, [submission.id]: result.message }));
      setPendingAction(null);
    }
  }

  async function copyReference(submission: PaymentSubmission) {
    try {
      await navigator.clipboard.writeText(submission.transactionReference);
      setToast(`Copied reference ${submission.transactionReference}.`);
    } catch {
      window.prompt("Copy this transaction reference:", submission.transactionReference);
    }
  }

  const dialogIsReject = pendingAction?.type === "reject";

  return (
    <AppShell
      active="review"
      title="Review queue"
      description="Check the reference and amount against your own records before recording income."
      pendingCount={hydrated ? countAwaitingReview(store) : undefined}
    >
      <p className="review-banner" role="status">
        <ClockIcon size={18} />
        {hydrated ? `${pending.length} awaiting review` : "Loading review queue…"}
      </p>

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

        <SkeletonHandoff
          loading={!hydrated}
          skeleton={
            <div className="review-grid" aria-hidden="true">
              <ReviewCardSkeleton />
              <ReviewCardSkeleton />
            </div>
          }
        >
          {pending.length ? (
            <div className="review-grid">
              {pending.map(({ request, submission }) => {
                const amountMatches = submission.amountMinor === request.amountMinor;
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
                        <h2 id={titleId}>{request.description}</h2>
                      </div>
                      <StatusBadge status={submission.status} />
                    </div>

                    <div className="review-details">
                      <div className="review-amount-strip">
                        <div className="review-amount-block">
                          <small>Submitted amount</small>
                          <strong className="review-amount-value">
                            {formatETB(submission.amountMinor)}
                          </strong>
                        </div>
                        <div className="review-amount-block">
                          <small>Requested amount</small>
                          <span className="review-amount-expected">
                            {formatETB(request.amountMinor)}
                          </span>
                        </div>
                      </div>

                      <dl className="detail-grid">
                        <div>
                          <dt>Customer</dt>
                          <dd>{submission.customerName}</dd>
                        </div>
                        <div>
                          <dt>Provider</dt>
                          <dd>{submission.provider}</dd>
                        </div>
                        <div>
                          <dt>Transaction reference</dt>
                          <dd>
                            <span className="reference-row">
                              <span className="reference-value">
                                {submission.transactionReference}
                              </span>
                              <button
                                type="button"
                                className="icon-button-sm"
                                aria-label={`Copy transaction reference ${submission.transactionReference}`}
                                onClick={() => copyReference(submission)}
                              >
                                <CopyIcon size={14} />
                              </button>
                            </span>
                          </dd>
                        </div>
                        <div>
                          <dt>Submitted</dt>
                          <dd>{formatDate(submission.createdAt)}</dd>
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
                            ? "Submitted amount matches the request."
                            : `Amount mismatch: this request is for ${formatETB(request.amountMinor)}. Do not confirm until this is resolved.`}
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
                          The reason is saved when you reject a submission.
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
                          onClick={() => requestReject(request, submission)}
                        >
                          <XCircleIcon size={16} />
                          Reject
                        </button>
                        <button
                          type="button"
                          className="button button-forest"
                          disabled={!amountMatches}
                          aria-describedby={matchNoteId}
                          onClick={() => setPendingAction({ type: "confirm", request, submission })}
                        >
                          <UserCheckIcon size={16} />
                          Manually confirm
                        </button>
                      </div>

                      <p className="review-disclaimer">
                        <ShieldCheckIcon size={15} aria-hidden="true" />
                        <span>
                          Manual confirmation records demo income. Only a payment provider can
                          verify settlement.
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
        </SkeletonHandoff>
      </section>

      {hydrated && reviewed.length ? (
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
                  <th scope="col">Customer</th>
                  <th scope="col">Reference</th>
                  <th scope="col" className="money">
                    Amount
                  </th>
                  <th scope="col">Status</th>
                  <th scope="col">Review note</th>
                </tr>
              </thead>
              <tbody>
                {reviewed.map(({ request, submission }) => (
                  <tr key={submission.id}>
                    <td className="cell-primary" data-label="Request">
                      <strong>{request.description}</strong>
                      <small>
                        Reviewed {formatDate(submission.reviewedAt ?? submission.createdAt)}
                      </small>
                    </td>
                    <td data-label="Customer">
                      <span className="cell-stack">
                        <strong>{submission.customerName}</strong>
                        <small>{submission.provider}</small>
                      </span>
                    </td>
                    <td data-label="Reference">
                      <span className="reference-value">{submission.transactionReference}</span>
                    </td>
                    <td className="money" data-label="Amount">
                      {formatETB(submission.amountMinor)}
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
            ? "The customer's reference will be marked rejected. The rejection reason is saved in review history."
            : "Only continue after you have compared the reference and amount with your own records."
        }
        confirmLabel={dialogIsReject ? "Reject submission" : "Record manual confirmation"}
        tone={dialogIsReject ? "danger" : "primary"}
        icon={dialogIsReject ? <XCircleIcon size={22} /> : <UserCheckIcon size={22} />}
        onConfirm={handleDialogConfirm}
        onCancel={() => setPendingAction(null)}
      >
        {pendingAction ? (
          <>
            <p className="dialog-detail">
              <strong>{pendingAction.request.description}</strong>
              <br />
              {pendingAction.submission.customerName} · {pendingAction.submission.provider}
              <br />
              <span className="reference-value">
                {pendingAction.submission.transactionReference}
              </span>{" "}
              · {formatETB(pendingAction.submission.amountMinor)}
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
                  not mark the payment as bank-verified.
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
