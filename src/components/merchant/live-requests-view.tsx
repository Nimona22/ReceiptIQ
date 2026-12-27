"use client";

import Link from "next/link";
import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import {
  CheckCircleIcon,
  CheckIcon,
  CircleAlertIcon,
  CopyIcon,
  ExternalLinkIcon,
  InfoIcon,
  PlusIcon,
  SearchIcon,
  XIcon,
} from "@/components/icons";
import { StatusBadge } from "@/components/status-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Toast } from "@/components/ui/toast";
import {
  formatLocalDateTime,
  formatMoneyMinor,
  getApiErrorMessage,
  getEffectiveStatus,
} from "@/lib/payments/format";
import type { LiveMerchantContext } from "@/lib/payments/server-page";
import type { PaginatedResult, PaymentRequestDTO } from "@/lib/payments/service";

type StatusFilter =
  | "all"
  | "created"
  | "pending_review"
  | "manually_confirmed"
  | "rejected"
  | "expired";

const filterOptions: ReadonlyArray<{ key: StatusFilter; label: string }> = [
  { key: "all", label: "All" },
  { key: "created", label: "Open" },
  { key: "pending_review", label: "Pending review" },
  { key: "manually_confirmed", label: "Manually confirmed" },
  { key: "rejected", label: "Rejected" },
  { key: "expired", label: "Expired" },
];

const PAGE_SIZE = 20;

function RequestsSkeleton({ showHeading = true }: { showHeading?: boolean }) {
  return (
    <section className="panel" aria-busy="true">
      {showHeading ? (
        <div className="panel-heading">
          <div>
            <h2>All requests</h2>
            <p>Loading payment requests…</p>
          </div>
        </div>
      ) : null}
      <div className="list-skeleton" aria-hidden="true">
        {[0, 1, 2, 3].map((item) => (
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
    </section>
  );
}

function LiveRequestsContent({ context }: { context: LiveMerchantContext }) {
  const searchParams = useSearchParams();
  const createdCode = searchParams.get("created");

  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<PaginatedResult<PaymentRequestDTO> | null>(null);
  const [pendingCount, setPendingCount] = useState<number | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(PAGE_SIZE),
      });
      if (statusFilter !== "all") params.set("status", statusFilter);

      const [requestsRes, pendingRes] = await Promise.all([
        fetch(`/api/payment-requests?${params.toString()}`, { cache: "no-store" }),
        fetch("/api/payment-submissions?status=pending_review&page=1&pageSize=1", {
          cache: "no-store",
        }),
      ]);

      const [requestsJson, pendingJson] = await Promise.all([
        requestsRes.json().catch(() => null),
        pendingRes.json().catch(() => null),
      ]);

      if (!requestsRes.ok) {
        setError(getApiErrorMessage(requestsJson, "We couldn't load payment requests."));
        return;
      }

      setResult(requestsJson as PaginatedResult<PaymentRequestDTO>);
      if (pendingRes.ok) {
        setPendingCount((pendingJson as PaginatedResult<unknown>).total);
      }
    } catch {
      setError("We couldn't reach the server. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const items = result?.items ?? [];
  const normalizedQuery = query.trim().toLowerCase();
  const visibleItems = normalizedQuery
    ? items.filter(
        (request) =>
          request.description.toLowerCase().includes(normalizedQuery) ||
          request.publicCode.toLowerCase().includes(normalizedQuery),
      )
    : items;

  const createdRequest = createdCode
    ? items.find((item) => item.publicCode === createdCode)
    : undefined;

  async function copyLink(code: string, description: string) {
    const url = `${window.location.origin}/pay/${code}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedCode(code);
      setToast(`Payment link copied for “${description}”.`);
      window.setTimeout(() => {
        setCopiedCode((current) => (current === code ? null : current));
      }, 2000);
    } catch {
      window.prompt("Copy this payment link:", url);
    }
  }

  function handleFilterChange(next: StatusFilter) {
    setStatusFilter(next);
    setPage(1);
  }

  function clearFilters() {
    setQuery("");
    setStatusFilter("all");
    setPage(1);
  }

  return (
    <AppShell
      active="requests"
      mode="live"
      merchantName={context.merchant.displayName}
      merchantSubtitle={context.merchant.businessType ?? "Merchant workspace"}
      userName={context.user.displayName ?? context.user.email ?? "Merchant owner"}
      userSubtitle={context.user.email ?? "Signed in"}
      title="Payment requests"
      description="Share a payment request link with your customer to collect a transaction reference."
      pendingCount={pendingCount}
      action={
        <Link className="button button-primary" href="/requests/new">
          <PlusIcon size={17} />
          New request
        </Link>
      }
    >
      {error ? (
        <div className="form-error-banner review-feedback" role="alert">
          <CircleAlertIcon size={18} aria-hidden="true" />
          <span className="review-feedback-text">{error}</span>
          <button type="button" className="text-button" onClick={() => void load()}>
            Retry
          </button>
        </div>
      ) : null}

      {createdCode ? (
        <div className="created-banner" role="status">
          <div className="created-banner-main">
            <span className="created-banner-icon" aria-hidden="true">
              <CheckCircleIcon size={21} />
            </span>
            <div className="created-banner-copy">
              <strong>Payment request created</strong>
              <p>
                {createdRequest ? `${createdRequest.description} · ` : ""}
                <span className="reference-value">{createdCode}</span>
              </p>
            </div>
          </div>
          <div className="created-banner-actions">
            <button
              type="button"
              className="button button-forest button-sm"
              onClick={() => copyLink(createdCode, createdRequest?.description ?? createdCode)}
            >
              {copiedCode === createdCode ? <CheckIcon size={15} /> : <CopyIcon size={15} />}
              {copiedCode === createdCode ? "Copied" : "Copy payment link"}
            </button>
            <Link
              href={`/pay/${createdCode}`}
              target="_blank"
              rel="noreferrer"
              className="button button-secondary button-sm"
            >
              <ExternalLinkIcon size={15} />
              Open payment page
              <span className="sr-only"> (opens in a new tab)</span>
            </Link>
          </div>
        </div>
      ) : null}

      <section className="panel requests-panel">
        <div className="panel-heading">
          <div>
            <h2>All requests</h2>
            <p aria-live="polite">
              {loading
                ? "Loading payment requests…"
                : result
                  ? normalizedQuery
                    ? `Showing ${visibleItems.length} matches on page ${result.page} (${result.total} total).`
                    : `${result.total} ${result.total === 1 ? "request" : "requests"} in your workspace.`
                  : "Unable to load requests."}
            </p>
          </div>
          <span className="table-meta">Minor-unit integer totals</span>
        </div>

        <div className="requests-toolbar">
          <div className="search-field">
            <SearchIcon size={17} aria-hidden="true" />
            <label className="sr-only" htmlFor="request-search">
              Search current page by description or code
            </label>
            <input
              id="request-search"
              type="search"
              className="text-input search-input"
              placeholder="Search this page…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              autoComplete="off"
            />
            {query ? (
              <button
                type="button"
                className="search-clear"
                aria-label="Clear search"
                onClick={() => setQuery("")}
              >
                <XIcon size={15} />
              </button>
            ) : null}
          </div>
          <div className="filter-chips" role="group" aria-label="Filter requests by status">
            {filterOptions.map((option) => (
              <button
                key={option.key}
                type="button"
                className="filter-chip"
                aria-pressed={statusFilter === option.key}
                onClick={() => handleFilterChange(option.key)}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <RequestsSkeleton showHeading={false} />
        ) : visibleItems.length === 0 ? (
          statusFilter === "all" && !normalizedQuery && (result?.total ?? 0) === 0 ? (
            <EmptyState
              icon={PlusIcon}
              title="No requests yet"
              description="Create your first payment request to get a shareable link for your customer."
              action={
                <Link href="/requests/new" className="button button-primary">
                  <PlusIcon size={17} />
                  Create payment request
                </Link>
              }
            />
          ) : (
            <EmptyState
              icon={SearchIcon}
              tone="neutral"
              title="No matching requests"
              description="Try a different search term or status filter."
              action={
                <button type="button" className="button button-secondary" onClick={clearFilters}>
                  Clear filters
                </button>
              }
            />
          )
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table responsive-table">
                <caption className="sr-only">Payment requests in your merchant workspace</caption>
                <thead>
                  <tr>
                    <th scope="col">Description</th>
                    <th scope="col">Created</th>
                    <th scope="col" className="money">
                      Amount
                    </th>
                    <th scope="col">Expires</th>
                    <th scope="col">Status</th>
                    <th scope="col">Share link</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleItems.map((request) => {
                    const effectiveStatus = getEffectiveStatus(request.status, request.expiresAt);
                    const wasCopied = copiedCode === request.publicCode;
                    return (
                      <tr key={request.id}>
                        <td className="cell-primary" data-label="Request">
                          <strong>{request.description}</strong>
                          <small>
                            Code: <span className="reference-value">{request.publicCode}</span>
                          </small>
                        </td>
                        <td data-label="Created">
                          <time dateTime={request.createdAt}>
                            {formatLocalDateTime(request.createdAt)}
                          </time>
                        </td>
                        <td className="money" data-label="Amount">
                          {formatMoneyMinor(request.amountMinor, request.currency)}
                        </td>
                        <td data-label="Expires">
                          {request.expiresAt ? (
                            <time dateTime={request.expiresAt}>
                              {formatLocalDateTime(request.expiresAt)}
                            </time>
                          ) : (
                            "No expiry"
                          )}
                        </td>
                        <td data-label="Status">
                          <StatusBadge status={effectiveStatus} />
                        </td>
                        <td className="cell-actions" data-label="Share link">
                          <button
                            type="button"
                            className="button button-secondary button-sm"
                            onClick={() => copyLink(request.publicCode, request.description)}
                            aria-label={`Copy link for ${request.description}`}
                          >
                            {wasCopied ? <CheckIcon size={15} /> : <CopyIcon size={15} />}
                            {wasCopied ? "Copied" : "Copy link"}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {result && result.totalPages > 1 ? (
              <div
                className="form-actions"
                style={{ justifyContent: "space-between", paddingTop: "1rem" }}
              >
                <button
                  type="button"
                  className="button button-secondary button-sm"
                  disabled={page <= 1}
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                >
                  Previous
                </button>
                <span className="table-meta">
                  Page {result.page} of {result.totalPages}
                </span>
                <button
                  type="button"
                  className="button button-secondary button-sm"
                  disabled={page >= result.totalPages}
                  onClick={() => setPage((current) => current + 1)}
                >
                  Next
                </button>
              </div>
            ) : null}
          </>
        )}
      </section>

      <p className="helper-note helper-note-inline">
        <InfoIcon size={15} aria-hidden="true" />
        <span>Links only collect references for manual review. They cannot transfer money.</span>
      </p>

      <Toast message={toast} onDismiss={() => setToast(null)} />
    </AppShell>
  );
}

export function LiveRequestsView({ context }: { context: LiveMerchantContext }) {
  return (
    <Suspense
      fallback={
        <AppShell
          active="requests"
          mode="live"
          merchantName={context.merchant.displayName}
          merchantSubtitle={context.merchant.businessType ?? "Merchant workspace"}
          userName={context.user.displayName ?? context.user.email ?? "Merchant owner"}
          userSubtitle={context.user.email ?? "Signed in"}
          title="Payment requests"
          description="Share a payment request link with your customer to collect a transaction reference."
          action={
            <Link className="button button-primary" href="/requests/new">
              <PlusIcon size={17} />
              New request
            </Link>
          }
        >
          <RequestsSkeleton />
        </AppShell>
      }
    >
      <LiveRequestsContent context={context} />
    </Suspense>
  );
}
