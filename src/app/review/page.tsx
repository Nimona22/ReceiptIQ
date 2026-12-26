"use client";

import { useState } from "react";
import { AppShell } from "@/components/app-shell";
import { StatusBadge } from "@/components/status-badge";
import { formatDate, formatETB } from "@/lib/demo-store";
import { useDemoStore } from "@/lib/use-demo-store";

export default function ReviewPage() {
  const { store, hydrated, reviewSubmission } = useDemoStore();
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [messages, setMessages] = useState<Record<string, string>>({});
  const pending = store.requests.flatMap((request) =>
    request.submissions
      .filter((submission) => submission.status === "pending_review")
      .map((submission) => ({ request, submission })),
  );

  function confirm(id: string) {
    const result = reviewSubmission(id, "manually_confirmed");
    setMessages((current) => ({ ...current, [id]: result.ok ? "Marked as manually confirmed. This is not bank verification." : result.message }));
  }

  function reject(id: string) {
    const result = reviewSubmission(id, "rejected", reasons[id]);
    setMessages((current) => ({ ...current, [id]: result.ok ? "Submission rejected." : result.message }));
  }

  return (
    <AppShell active="review" title="Review queue" description="Review submitted payment references before recording income.">
      <section className="review-intro">
        <div><span className="review-count">{pending.length}</span><div><strong>Submissions waiting</strong><small>Check the transaction in your banking app before making a decision.</small></div></div>
        <span className="status-badge status-pending_review">Merchant review required</span>
      </section>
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
                {messages[submission.id] ? <p className="inline-message" role="status">{messages[submission.id]}</p> : null}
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
    </AppShell>
  );
}
