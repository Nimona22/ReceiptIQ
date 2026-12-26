"use client";

import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { StatusBadge } from "@/components/status-badge";
import {
  calculateRecordedIncomeMinor,
  countAwaitingReview,
  countOpenRequests,
  formatDate,
  formatETB,
  getEffectiveRequestStatus,
} from "@/lib/demo-store";
import { useDemoStore } from "@/lib/use-demo-store";

export default function DashboardPage() {
  const { store, hydrated, resetDemo } = useDemoStore();
  const requests = store.requests;
  const pending = requests.flatMap((request) => {
    const status = getEffectiveRequestStatus(request);
    if (status === "manually_confirmed" || status === "verified" || status === "rejected" || status === "cancelled") {
      return [];
    }
    return request.submissions
      .filter((submission) => submission.status === "pending_review" || submission.status === "submitted")
      .map((submission) => ({ request, submission }));
  });
  const income = calculateRecordedIncomeMinor(store);
  const awaiting = countAwaitingReview(store);
  const openRequests = countOpenRequests(store);

  return (
    <AppShell
      active="dashboard"
      title="Overview"
      description="A clear view of payment activity at your campus store."
      action={<Link className="button button-primary" href="/requests/new">＋ Create payment request</Link>}
    >
      <section className="stats-grid">
        <article className="stat-card">
          <div className="stat-top"><span className="stat-icon green">↗</span><span className="stat-label">Recorded income</span></div>
          <strong className="stat-value">{hydrated ? formatETB(income) : "—"}</strong>
          <span className="stat-foot">Manually confirmed demo transactions</span>
        </article>
        <article className="stat-card">
          <div className="stat-top"><span className="stat-icon amber">◷</span><span className="stat-label">Awaiting review</span></div>
          <strong className="stat-value">{hydrated ? awaiting : "—"}</strong>
          <span className="stat-foot">Customer submissions to review</span>
        </article>
        <article className="stat-card">
          <div className="stat-top"><span className="stat-icon blue">▤</span><span className="stat-label">Open requests</span></div>
          <strong className="stat-value">{hydrated ? openRequests : "—"}</strong>
          <span className="stat-foot">Waiting for a customer payment</span>
        </article>
      </section>

      <section className="content-grid">
        <article className="panel">
          <div className="panel-heading">
            <div><h2>Needs your attention</h2><p>Review submitted payment references.</p></div>
            <Link href="/review" className="text-link">Review queue <span>→</span></Link>
          </div>
          {!hydrated ? <div className="loading-line">Loading demo records…</div> : pending.length ? (
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Customer</th><th>Payment request</th><th>Amount</th><th>Status</th><th /></tr></thead>
                <tbody>
                  {pending.slice(0, 4).map(({ request, submission }) => (
                    <tr key={submission.id}>
                      <td><strong>{submission.customerName}</strong><small>{submission.provider}</small></td>
                      <td>{request.description}</td>
                      <td className="money">{formatETB(submission.amountMinor)}</td>
                      <td><StatusBadge status={submission.status} /></td>
                      <td><Link href="/review" className="row-link">Review</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="empty-state"><span>✓</span><strong>You&apos;re all caught up</strong><p>No submissions are waiting for review.</p></div>
          )}
        </article>

        <article className="panel quick-panel">
          <div className="panel-heading"><div><h2>Quick actions</h2><p>Common merchant tasks.</p></div></div>
          <Link href="/requests/new" className="quick-action"><span className="quick-icon">＋</span><span><strong>Create a payment request</strong><small>Set an amount and share a payment link.</small></span><b>→</b></Link>
          <Link href="/requests" className="quick-action"><span className="quick-icon lavender">▤</span><span><strong>Manage requests</strong><small>See open and completed requests.</small></span><b>→</b></Link>
          <Link href="/review" className="quick-action"><span className="quick-icon amber">✓</span><span><strong>Review payments</strong><small>Check customer-submitted references.</small></span><b>→</b></Link>
        </article>
      </section>

      <section className="panel recent-panel">
        <div className="panel-heading">
          <div><h2>Recent payment requests</h2><p>Latest activity from this demo workspace.</p></div>
          <Link href="/requests" className="text-link">View all <span>→</span></Link>
        </div>
        {!hydrated ? <div className="loading-line">Loading demo records…</div> : <div className="request-list">
          {requests.slice(0, 4).map((request) => (
            <div className="request-row" key={request.id}>
              <span className="request-symbol">ETB</span>
              <span className="request-main"><strong>{request.description}</strong><small>Created {formatDate(request.createdAt)} · {request.submissions.length} submission(s)</small></span>
              <strong className="request-amount">{formatETB(request.amountMinor)}</strong>
              <StatusBadge status={getEffectiveRequestStatus(request)} />
            </div>
          ))}
        </div>}
      </section>
      <div className="demo-tools">
        <span>Using sample records stored in this browser.</span>
        <button type="button" className="text-button" onClick={() => {
          if (window.confirm("Reset all local demo records to the sample data?")) resetDemo();
        }}>Reset demo data</button>
      </div>
    </AppShell>
  );
}
