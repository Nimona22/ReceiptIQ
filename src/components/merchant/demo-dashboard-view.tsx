"use client";
import Link from "next/link";
import { useState } from "react";
import { SkeletonHandoff } from "@/components/ui/skeleton-handoff";
import { Engraving } from "@/components/brand";
import { Activity } from "@/components/activity";
import { AppShell } from "@/components/app-shell";
import {
  CheckCircleIcon,
  ClockIcon,
  InfoIcon,
  PlusIcon,
  ReceiptTextIcon,
  RotateCcwIcon,
} from "@/components/icons";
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
import { initialsFromLabel } from "@/lib/payments/format";
import { useDemoStore } from "@/lib/use-demo-store";

export function DemoDashboardView() {
  const { store, hydrated, resetDemo } = useDemoStore();
  const [resetOpen, setResetOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const requests = store.requests;
  const pending = requests.flatMap((request) => {
    const status = getEffectiveRequestStatus(request);
    if (
      status === "manually_confirmed" ||
      status === "verified" ||
      status === "rejected" ||
      status === "cancelled"
    ) {
      return [];
    }
    return request.submissions
      .filter(
        (submission) => submission.status === "pending_review" || submission.status === "submitted",
      )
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
      description={
        hydrated
          ? new Intl.DateTimeFormat("en-US", { dateStyle: "full" }).format(new Date())
          : "Campus Store"
      }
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

      <section className="overview" aria-label="Workspace summary">
        <article className="income voucher-fold">
          <Engraving />
          <div>
            <div className="income-head">
              <h2>Recorded income</h2>
            </div>
            <SkeletonHandoff
              loading={!hydrated}
              skeleton={<span className="skeleton skeleton-stat" />}
            >
              {<strong className="income-value">{formatETB(income)}</strong>}
            </SkeletonHandoff>
            <p>From manually confirmed payments only</p>
          </div>
          <div className="income-footer">
            <Link href="/requests">
              <ReceiptTextIcon size={17} />
              <span>
                {hydrated ? openRequests : "…"} open {openRequests === 1 ? "request" : "requests"}
              </span>
            </Link>
          </div>
        </article>
        <article className="panel attention">
          <h2>
            <ClockIcon size={19} /> Awaiting review <span>{hydrated ? awaiting : "…"}</span>
          </h2>
          <SkeletonHandoff
            loading={!hydrated}
            skeleton={<span className="skeleton skeleton-block" />}
          >
            {pending.length ? (
              <ul>
                {pending.slice(0, 4).map(({ request, submission }) => (
                  <li key={submission.id}>
                    <Link href={`/review#submission-${submission.id}`} className="attention-row">
                      <span className="initials" aria-hidden="true">
                        {initialsFromLabel(submission.customerName)}
                      </span>
                      <span>
                        <strong>{submission.customerName}</strong>
                        <small>{request.description}</small>
                      </span>
                      <span>
                        <strong>{formatETB(submission.amountMinor)}</strong>
                        <small>{submission.provider}</small>
                      </span>
                      <span className="sr-only">Submitted {formatDate(submission.createdAt)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState
                icon={CheckCircleIcon}
                tone="success"
                title="You’re all caught up"
                description="New references will appear here."
              />
            )}
          </SkeletonHandoff>
          <Link href="/review" className="text-link">
            Open review queue
          </Link>
        </article>
      </section>

      <Activity store={store} hydrated={hydrated} />

      <div className="demo-tools">
        <span className="demo-tools-copy">
          <InfoIcon size={15} aria-hidden="true" />
          <span>Demo records are separate from your account.</span>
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
        holdToConfirm
        tone="danger"
        icon={<RotateCcwIcon size={21} />}
        onConfirm={handleReset}
        onCancel={() => setResetOpen(false)}
      >
        <p className="dialog-detail">
          Requests, submissions and manually confirmed income saved in this browser will be removed.
          This cannot be undone.
        </p>
      </ConfirmDialog>

      <Toast message={toast} onDismiss={() => setToast(null)} />
    </AppShell>
  );
}
