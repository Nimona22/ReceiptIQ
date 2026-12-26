"use client";

import { useState } from "react";
import { AppShell } from "@/components/app-shell";
import { StatusBadge } from "@/components/status-badge";
import {
  formatDate,
  formatETB,
  getEffectiveRequestStatus,
} from "@/lib/demo-store";
import { useDemoStore } from "@/lib/use-demo-store";

type FeedbackBanner = {
  tone: "success" | "error";
  text: string;
};

export default function ReviewPage() {
  const { store, hydrated, reviewSubmission } = useDemoStore();
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [messages, setMessages] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<FeedbackBanner | null>(null);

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
      .filter((submission) => submission.status === "pending_review" || submission.status === "submitted")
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

  function confirm(id: string) {
    const result = reviewSubmission(id, "manually_confirmed");
    if (result.ok) {
      setFeedback({
        tone: "success",
        text: "Marked as manually confirmed. This records your manual review — it is not bank verification.",
      });
      setMessages((current) => {
        const next = { ...current };
        delete next[id];
        return next;
      });
    } else {
      setFeedback({ tone: "error", text: result.message });
      setMessages((current) => ({ ...current, [id]: result.message }));
    }
  }

  function reject(id: string) {
    const result = reviewSubmission(id, "rejected", reasons[id]);
    if (result.ok) {
      setFeedback({ tone: "success", text: "Submission rejected and recorded in review history." });
      setMessages((current) => {
        const next = { ...current };
        delete next[id];
        return next;
      });
    } else {
      setFeedback({ tone: "error", text: result.message });
      setMessages((current) => ({ ...current, [id]: result.message }));
    }
  }

  return (
    <AppShell active="review" title="Review queue" description="Review submitted payment references before recording income.">
      <section className="review-intro">
        <div>
          <span className="review-count">{hydrated ? pending.length : "—"}</span>
          <div>
            <strong>Submissions waiting</strong>
            <small>Check the transaction in your banking app before making a decision.</small>
          </div>
        </div>
        <span className="status-badge status-pending_review">Merchant review required</span>
      </section>

      {feedback ? (
        <div className={`feedback-banner ${feedback.tone}`} role="status">
          <span>{feedback.text}</span>
          <button type="button" className="text-button" onClick={() => setFeedback(null)}>Dismiss</button>
        </div>
      ) : null}

      {!hydrated ? <div className="panel loading-line">Loading demo records…</div> : pending.length ? (
        <div className="review-grid">
          {pending.map(({ request, submission }) => {
            const amountMatches = submission.amountMinor === request.amountMinor;
            return (
              <article className="panel review-card" key={submission.id}>
                <div className="review-card-top"><div><p className="eyebrow">PAYMENT SUBMISSION</p><h2>{request.description}</h2></div><StatusBadge status={submission.status} /></div>
                <div className="review-amount">{formatETB(submission.amountMinor)}<small>Submitted amount</small></div>
                <div className="detail-grid">
                  <div><small>Customer</small><strong>{submission.customerName}</strong></div>
                  <div><small>Payment method</small><strong>{submission.provider}</strong></div>
                  <div><small>Transaction reference</small><strong className="reference-value">{submission.transactionReference}</strong></div>
                  <div><small>Submitted</small><strong>{formatDate(submission.createdAt)}</strong></div>
                </div>
                <div className={amountMatches ? "match-note good" : "match-note warning"}>
                  <span>{amountMatches ? "✓" : "!"}</span>
                  {amountMatches ? "Submitted amount matches the request." : `Expected ${formatETB(request.amountMinor)}. Amount mismatch — do not confirm without resolving it.`}
                </div>
                <label className="field-label" htmlFor={`reason-${submission.id}`}>Rejection reason (required only to reject)</label>
                <input id={`reason-${submission.id}`} className="text-input" value={reasons[submission.id] || ""} onChange={(event) => setReasons((current) => ({ ...current, [submission.id]: event.target.value }))} placeholder="e.g. No matching credit received" />
                {messages[submission.id] ? <p className="form-error" role="alert">{messages[submission.id]}</p> : null}
                <div className="review-actions">
                  <button className="button button-danger" onClick={() => reject(submission.id)}>Reject</button>
                  <button className="button button-primary" disabled={!amountMatches} onClick={() => confirm(submission.id)}>Manually confirm</button>
                </div>
                <p className="muted-small">Only a trusted payment-provider integration can label this payment “Verified”. This action records your manual review.</p>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="panel empty-state large-empty"><span>✓</span><strong>No pending submissions</strong><p>New customer submissions will appear here.</p></div>
      )}

      {hydrated && reviewed.length ? (
        <section className="panel reviewed-panel">
          <div className="panel-heading">
            <div>
              <h2>Reviewed submissions</h2>
              <p>{reviewed.length} reviewed record(s). Manual confirmation is distinct from provider verification.</p>
            </div>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Request</th>
                  <th>Customer / Provider</th>
                  <th>Reference</th>
                  <th>Amount</th>
                  <th>Status</th>
                  <th>Review note</th>
                </tr>
              </thead>
              <tbody>
                {reviewed.map(({ request, submission }) => (
                  <tr key={submission.id}>
                    <td>
                      <strong>{request.description}</strong>
                      <small>{formatDate(submission.reviewedAt ?? submission.createdAt)}</small>
                    </td>
                    <td>
                      <strong>{submission.customerName}</strong>
                      <small>{submission.provider}</small>
                    </td>
                    <td className="reference-value">{submission.transactionReference}</td>
                    <td className="money">{formatETB(submission.amountMinor)}</td>
                    <td><StatusBadge status={submission.status} /></td>
                    <td className="review-reason-cell">{submission.reviewReason || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </AppShell>
  );
}
