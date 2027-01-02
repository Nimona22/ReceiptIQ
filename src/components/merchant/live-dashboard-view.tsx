"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { SkeletonHandoff } from "@/components/ui/skeleton-handoff";
import { LiveActivity } from "@/components/activity";
import { AppShell } from "@/components/app-shell";
import { Engraving } from "@/components/brand";
import {
  CheckCircleIcon,
  CircleAlertIcon,
  ClockIcon,
  PlusIcon,
  ReceiptTextIcon,
} from "@/components/icons";
import { EmptyState } from "@/components/ui/empty-state";
import {
  formatLocalDateTime,
  formatMoneyMinor,
  getApiErrorMessage,
  initialsFromLabel,
} from "@/lib/payments/format";
import type { LiveMerchantContext } from "@/lib/payments/server-page";
import type {
  EnrichedPaymentSubmissionDTO,
  PaginatedResult,
  PaymentRequestDTO,
  ReportsSummaryDTO,
  TransactionDTO,
} from "@/lib/payments/service";

type DashboardData = {
  summary: ReportsSummaryDTO;
  recentRequests: PaymentRequestDTO[];
  openRequestCount: number;
  pendingSubmissions: EnrichedPaymentSubmissionDTO[];
  pendingTotal: number;
  recentTransactions: TransactionDTO[];
};

export function LiveDashboardView({ context }: { context: LiveMerchantContext }) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [summaryRes, requestsRes, openRes, pendingRes, txRes] = await Promise.all([
        fetch("/api/reports/summary", { cache: "no-store" }),
        fetch("/api/payment-requests?page=1&pageSize=4", { cache: "no-store" }),
        fetch("/api/payment-requests?page=1&pageSize=1&status=created", { cache: "no-store" }),
        fetch("/api/payment-submissions?status=pending_review&page=1&pageSize=4", {
          cache: "no-store",
        }),
        fetch("/api/transactions?page=1&pageSize=4", { cache: "no-store" }),
      ]);

      const [summaryJson, requestsJson, openJson, pendingJson, txJson] = await Promise.all([
        summaryRes.json().catch(() => null),
        requestsRes.json().catch(() => null),
        openRes.json().catch(() => null),
        pendingRes.json().catch(() => null),
        txRes.json().catch(() => null),
      ]);

      const failed = [
        { res: summaryRes, json: summaryJson },
        { res: requestsRes, json: requestsJson },
        { res: openRes, json: openJson },
        { res: pendingRes, json: pendingJson },
        { res: txRes, json: txJson },
      ].find((item) => !item.res.ok);

      if (failed) {
        setError(getApiErrorMessage(failed.json, "We couldn't load your dashboard right now."));
        return;
      }

      const summary = summaryJson as ReportsSummaryDTO;
      const requestsPage = requestsJson as PaginatedResult<PaymentRequestDTO>;
      const openPage = openJson as PaginatedResult<PaymentRequestDTO>;
      const pendingPage = pendingJson as PaginatedResult<EnrichedPaymentSubmissionDTO>;
      const txPage = txJson as PaginatedResult<TransactionDTO>;

      setData({
        summary,
        recentRequests: requestsPage.items,
        openRequestCount: openPage.total,
        pendingSubmissions: pendingPage.items,
        pendingTotal: pendingPage.total,
        recentTransactions: txPage.items,
      });
    } catch {
      setError("We couldn't reach the server. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const etbSummary = data?.summary.byCurrency.find((entry) => entry.currency === "ETB");
  const primarySummary = etbSummary ?? data?.summary.byCurrency[0];
  const otherSummaries = data?.summary.byCurrency.filter(
    (entry) => entry.currency !== primarySummary?.currency,
  );
  const primaryIncomeText = primarySummary
    ? formatMoneyMinor(primarySummary.incomeMinor, primarySummary.currency)
    : formatMoneyMinor(0, "ETB");

  const awaiting = data?.pendingTotal ?? 0;
  const openRequests = data?.openRequestCount ?? 0;

  return (
    <AppShell
      active="dashboard"
      mode="live"
      merchantName={context.merchant.displayName}
      merchantSubtitle={context.merchant.businessType ?? "Merchant workspace"}
      userName={context.user.displayName ?? context.user.email ?? "Merchant owner"}
      userSubtitle={context.user.email ?? "Signed in"}
      title="Overview"
      description={new Intl.DateTimeFormat("en-US", { dateStyle: "full" }).format(new Date())}
      pendingCount={loading ? undefined : awaiting}
      action={
        <Link className="button button-primary" href="/requests/new">
          <PlusIcon size={17} />
          Create payment request
        </Link>
      }
    >
      <p className="sr-only" role="status">
        {loading
          ? "Loading workspace records…"
          : error
            ? "Workspace records unavailable."
            : "Workspace records loaded."}
      </p>

      {error ? (
        <div className="form-error-banner review-feedback" role="alert">
          <CircleAlertIcon size={18} aria-hidden="true" />
          <span className="review-feedback-text">{error}</span>
          <button type="button" className="text-button" onClick={() => void load()}>
            Retry
          </button>
        </div>
      ) : null}

      <section className="overview" aria-label="Workspace summary">
        <article className="income voucher-fold">
          <Engraving />
          <div>
            <div className="income-head">
              <h2>Recorded income</h2>
            </div>
            <SkeletonHandoff
              loading={loading}
              skeleton={<span className="skeleton skeleton-stat" />}
            >
              {
                <strong className="income-value">
                  {error ? "Unavailable" : primaryIncomeText}
                </strong>
              }
            </SkeletonHandoff>
            <p>
              {primarySummary
                ? `Manual: ${formatMoneyMinor(primarySummary.manualIncomeMinor, primarySummary.currency)} · Provider source: ${formatMoneyMinor(primarySummary.providerIncomeMinor, primarySummary.currency)}`
                : "Computed from persisted transaction records"}
            </p>
            {otherSummaries && otherSummaries.length > 0 ? (
              <p>
                {otherSummaries
                  .map((entry) => formatMoneyMinor(entry.incomeMinor, entry.currency))
                  .join(" · ")}
              </p>
            ) : null}
          </div>
          <div className="income-footer">
            <Link href="/requests">
              <ReceiptTextIcon size={17} />
              <span>
                {loading ? "…" : openRequests} open {openRequests === 1 ? "request" : "requests"}
              </span>
            </Link>
          </div>
        </article>
        <article className="panel attention">
          <h2>
            <ClockIcon size={19} /> Awaiting review <span>{loading ? "…" : awaiting}</span>
          </h2>
          <SkeletonHandoff
            loading={loading}
            skeleton={<span className="skeleton skeleton-block" />}
          >
            {error ? (
              <EmptyState
                icon={CircleAlertIcon}
                title="Review queue unavailable"
                description="Use Retry above to load submissions again."
              />
            ) : data && data.pendingSubmissions.length > 0 ? (
              <ul>
                {data.pendingSubmissions.slice(0, 4).map((submission) => {
                  const providerLabel = submission.providerName ?? "Payment provider";
                  const displayAmount =
                    submission.submittedAmountMinor ?? submission.paymentRequest.amountMinor;
                  const displayCurrency = submission.currency ?? submission.paymentRequest.currency;
                  return (
                    <li key={submission.id}>
                      <Link href={`/review#submission-${submission.id}`} className="attention-row">
                        <span className="initials" aria-hidden="true">
                          {initialsFromLabel(providerLabel)}
                        </span>
                        <span>
                          <strong>{providerLabel}</strong>
                          <small>{submission.paymentRequest.description}</small>
                        </span>
                        <span>
                          <strong>{formatMoneyMinor(displayAmount, displayCurrency)}</strong>
                          <small>{submission.transactionReference ?? "—"}</small>
                        </span>
                        <span className="sr-only">
                          Submitted {formatLocalDateTime(submission.createdAt)}
                        </span>
                      </Link>
                    </li>
                  );
                })}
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

      <LiveActivity
        requests={data?.recentRequests ?? []}
        transactions={data?.recentTransactions ?? []}
        loading={loading}
        failed={Boolean(error)}
      />
    </AppShell>
  );
}
