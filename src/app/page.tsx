"use client";

import Link from "next/link";
import { useState } from "react";
import { AppShell } from "@/components/app-shell";
import {
  ArrowRightIcon,
  CheckCircleIcon,
  ClockIcon,
  InfoIcon,
  PlusIcon,
  ReceiptTextIcon,
  RotateCcwIcon,
  TrendingUpIcon,
} from "@/components/icons";
import { StatusBadge } from "@/components/status-badge";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Toast } from "@/components/ui/toast";
import {
  calculateRecordedIncomeMinor,
  countAwaitingReview,
  countOpenRequests,
  formatDate,
  formatETB,
  getEffectiveRequestStatus,
} from "@/lib/demo-store";
import { useDemoStore } from "@/lib/use-demo-store";

function initialsFor(name: string): string {
  const parts = name.replace(/[^\p{L}\p{N} ]/gu, " ").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  return parts
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

export default function DashboardPage() {
  const { store, hydrated, resetDemo } = useDemoStore();
  const [resetOpen, setResetOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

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

  function handleReset() {
    resetDemo();
    setResetOpen(false);
    setToast("Demo data reset to the sample records stored in this browser.");
  }

  return (
    <AppShell
      active="dashboard"
      title="Overview"
      description="A clear view of payment activity at your campus store."
      pendingCount={hydrated ? awaiting : undefined}
      action={
        <Link className="button button-primary" href="/requests/new">
          <PlusIcon size={17} />
          Create payment request
        </Link>
      }
    >
      <p className="sr-only" role="status">
        {hydrated ? "Demo records loaded." : "Loading demo records…"}
      </p>

      <section className="stats-grid" aria-label="Workspace summary">
        <article className="stat-card stat-card-featured">
          <div className="stat-card-head">
            <span className="stat-label">Recorded income</span>
            <span className="stat-icon green" aria-hidden="true">
              <TrendingUpIcon size={18} />
            </span>
          </div>
          {hydrated ? (
            <strong className="stat-value">{formatETB(income)}</strong>
          ) : (
            <span className="skeleton skeleton-stat" aria-hidden="true" />
          )}
          <p className="stat-foot">Manually confirmed demo transactions. Not bank-verified.</p>
        </article>

        <article className="stat-card">
          <div className="stat-card-head">
            <span className="stat-label">Awaiting review</span>
            <span className="stat-icon amber" aria-hidden="true">
              <ClockIcon size={18} />
            </span>
          </div>
          {hydrated ? (
            <strong className="stat-value">{awaiting}</strong>
          ) : (
            <span className="skeleton skeleton-stat skeleton-stat-short" aria-hidden="true" />
          )}
          <p className="stat-foot">Customer submissions waiting for your manual review.</p>
        </article>

        <article className="stat-card">
          <div className="stat-card-head">
            <span className="stat-label">Open requests</span>
            <span className="stat-icon blue" aria-hidden="true">
              <ReceiptTextIcon size={18} />
            </span>
          </div>
          {hydrated ? (
            <strong className="stat-value">{openRequests}</strong>
          ) : (
            <span className="skeleton skeleton-stat skeleton-stat-short" aria-hidden="true" />
          )}
          <p className="stat-foot">Requests still waiting for a customer payment.</p>
        </article>
      </section>

      <section className="content-grid">
        <article className="panel attention-panel">
          <div className="panel-heading">
            <div>
              <h2>Needs your attention</h2>
              <p>Submitted payment references waiting for manual review.</p>
            </div>
            <Link href="/review" className="text-link">
              Open review queue
              <ArrowRightIcon size={15} />
            </Link>
          </div>

          {!hydrated ? (
            <div className="list-skeleton" aria-hidden="true">
              {[0, 1, 2].map((item) => (
                <div className="skeleton-row" key={item}>
                  <span className="skeleton skeleton-avatar" />
                  <span className="skeleton-row-copy">
                    <span className="skeleton skeleton-line" />
                    <span className="skeleton skeleton-line skeleton-line-short" />
                  </span>
                  <span className="skeleton skeleton-pill" />
                </div>
              ))}
            </div>
          ) : pending.length ? (
            <ul className="attention-list">
              {pending.slice(0, 4).map(({ request, submission }) => (
                <li key={submission.id}>
                  <Link href="/review" className="attention-row">
                    <span className="attention-avatar" aria-hidden="true">
                      {initialsFor(submission.customerName)}
                    </span>
                    <span className="attention-main">
                      <span className="attention-title">
                        <strong>{submission.customerName}</strong>
                        <span className="attention-sep" aria-hidden="true">
                          ·
                        </span>
                        <span>{request.description}</span>
                      </span>
                      <small>
                        {submission.provider} · Submitted {formatDate(submission.createdAt)}
                      </small>
                    </span>
                    <span className="attention-side">
                      <strong className="attention-amount">{formatETB(submission.amountMinor)}</strong>
                      <StatusBadge status={submission.status} />
                    </span>
                    <ArrowRightIcon size={16} className="attention-arrow" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              icon={CheckCircleIcon}
              tone="success"
              title="You're all caught up"
              description="No submissions are waiting for review right now. New customer submissions will appear here."
            />
          )}
        </article>

        <article className="panel quick-panel">
          <div className="panel-heading">
            <div>
              <h2>Quick actions</h2>
              <p>Common merchant tasks.</p>
            </div>
          </div>
          <ul className="quick-list">
            <li>
              <Link href="/requests/new" className="quick-action">
                <span className="quick-icon brand" aria-hidden="true">
                  <PlusIcon size={18} />
                </span>
                <span className="quick-action-copy">
                  <strong>Create a payment request</strong>
                  <small>Set an amount and share a payment link.</small>
                </span>
                <ArrowRightIcon size={16} className="quick-action-arrow" aria-hidden="true" />
              </Link>
            </li>
            <li>
              <Link href="/requests" className="quick-action">
                <span className="quick-icon slate" aria-hidden="true">
                  <ReceiptTextIcon size={18} />
                </span>
                <span className="quick-action-copy">
                  <strong>Manage requests</strong>
                  <small>See open and completed requests.</small>
                </span>
                <ArrowRightIcon size={16} className="quick-action-arrow" aria-hidden="true" />
              </Link>
            </li>
            <li>
              <Link href="/review" className="quick-action">
                <span className="quick-icon amber" aria-hidden="true">
                  <CheckCircleIcon size={18} />
                </span>
                <span className="quick-action-copy">
                  <strong>Review payments</strong>
                  <small>Check customer-submitted references.</small>
                </span>
                <ArrowRightIcon size={16} className="quick-action-arrow" aria-hidden="true" />
              </Link>
            </li>
          </ul>
        </article>
      </section>

      <section className="panel recent-panel">
        <div className="panel-heading">
          <div>
            <h2>Recent payment requests</h2>
            <p>Latest activity from this demo workspace.</p>
          </div>
          <Link href="/requests" className="text-link">
            View all
            <ArrowRightIcon size={15} />
          </Link>
        </div>

        {!hydrated ? (
          <div className="list-skeleton" aria-hidden="true">
            {[0, 1, 2].map((item) => (
              <div className="skeleton-row" key={item}>
                <span className="skeleton skeleton-avatar" />
                <span className="skeleton-row-copy">
                  <span className="skeleton skeleton-line" />
                  <span className="skeleton skeleton-line skeleton-line-short" />
                </span>
                <span className="skeleton skeleton-pill" />
              </div>
            ))}
          </div>
        ) : requests.length ? (
          <ul className="request-list">
            {requests.slice(0, 4).map((request) => (
              <li key={request.id}>
                <div className="request-row">
                  <span className="request-symbol" aria-hidden="true">
                    <ReceiptTextIcon size={18} />
                  </span>
                  <span className="request-main">
                    <strong>{request.description}</strong>
                    <small>
                      Created {formatDate(request.createdAt)} · {request.submissions.length}{" "}
                      {request.submissions.length === 1 ? "submission" : "submissions"}
                    </small>
                  </span>
                  <span className="request-side">
                    <strong className="request-amount">{formatETB(request.amountMinor)}</strong>
                    <StatusBadge status={getEffectiveRequestStatus(request)} />
                  </span>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            icon={ReceiptTextIcon}
            title="No payment requests yet"
            description="Create your first payment request to start collecting customer references."
            action={
              <Link href="/requests/new" className="button button-primary">
                <PlusIcon size={17} />
                Create payment request
              </Link>
            }
          />
        )}
      </section>

      <div className="demo-tools">
        <span className="demo-tools-copy">
          <InfoIcon size={15} aria-hidden="true" />
          <span>Using sample records stored only in this browser.</span>
        </span>
        <button type="button" className="text-button" onClick={() => setResetOpen(true)}>
          <RotateCcwIcon size={14} aria-hidden="true" />
          Reset demo data
        </button>
      </div>

      <ConfirmDialog
        open={resetOpen}
        title="Reset demo data?"
        description="This restores the sample payment requests and clears anything you created or reviewed in this browser."
        confirmLabel="Reset demo data"
        tone="danger"
        icon={<RotateCcwIcon size={21} />}
        onConfirm={handleReset}
        onCancel={() => setResetOpen(false)}
      >
        <p className="dialog-detail">
          Requests, submissions and manually confirmed income saved in this browser will be removed. This cannot be
          undone.
        </p>
      </ConfirmDialog>

      <Toast message={toast} onDismiss={() => setToast(null)} />
    </AppShell>
  );
}
