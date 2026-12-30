"use client";

import Link from "next/link";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import {
  CheckCircleIcon,
  CheckIcon,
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
  countAwaitingReview,
  formatDate,
  formatETB,
  getEffectiveRequestStatus,
  type PaymentRequest,
  type RequestStatus,
} from "@/lib/demo-store";
import { useDemoStore } from "@/lib/use-demo-store";

type StatusFilter = "all" | "open" | "pending_review" | "manually_confirmed" | "closed";

const filterOptions: ReadonlyArray<{ key: StatusFilter; label: string }> = [
  { key: "all", label: "All" },
  { key: "open", label: "Open" },
  { key: "pending_review", label: "Pending review" },
  { key: "manually_confirmed", label: "Manually confirmed" },
  { key: "closed", label: "Closed" },
];

function matchesFilter(status: RequestStatus, filter: StatusFilter): boolean {
  switch (filter) {
    case "all":
      return true;
    case "open":
      return status === "created";
    case "pending_review":
      return status === "pending_review" || status === "submitted";
    case "manually_confirmed":
      return status === "manually_confirmed";
    case "closed":
      return (
        status === "rejected" ||
        status === "expired" ||
        status === "cancelled" ||
        status === "verified"
      );
  }
}

function matchesQuery(request: PaymentRequest, query: string): boolean {
  if (!query) return true;
  const haystack = [
    request.description,
    request.publicCode,
    ...request.submissions.flatMap((submission) => [
      submission.customerName,
      submission.provider,
      submission.transactionReference,
    ]),
  ]
    .join(" ")
    .toLowerCase();
  return haystack.includes(query);
}

function RequestsSkeleton({ showHeading = true }: { showHeading?: boolean }) {
  return (
    <section className="panel" aria-busy="true">
      {showHeading ? (
        <div className="panel-heading">
          <div>
            <h2>All requests</h2>
            <p>Loading demo records…</p>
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

function DemoRequestsContent() {
  const { store, hydrated } = useDemoStore();
  const searchParams = useSearchParams();
  const createdCode = searchParams.get("created");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const createdRequest = createdCode
    ? store.requests.find((item) => item.publicCode === createdCode)
    : undefined;

  const normalizedQuery = query.trim().toLowerCase();
  const hasFilters = normalizedQuery.length > 0 || statusFilter !== "all";

  const filterCounts = filterOptions.reduce<Record<StatusFilter, number>>(
    (counts, option) => {
      counts[option.key] = store.requests.filter((request) =>
        matchesFilter(getEffectiveRequestStatus(request), option.key),
      ).length;
      return counts;
    },
    { all: 0, open: 0, pending_review: 0, manually_confirmed: 0, closed: 0 },
  );

  const filtered = store.requests.filter((request) => {
    const effective = getEffectiveRequestStatus(request);
    return matchesFilter(effective, statusFilter) && matchesQuery(request, normalizedQuery);
  });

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

  function clearFilters() {
    setQuery("");
    setStatusFilter("all");
  }

  return (
    <AppShell
      active="requests"
      title="Payment requests"
      description="Copy a link and open it in another tab of this browser."
      pendingCount={hydrated ? countAwaitingReview(store) : undefined}
      action={
        <Link className="button button-primary" href="/requests/new">
          <PlusIcon size={17} />
          New request
        </Link>
      }
    >
      {hydrated && createdRequest ? (
        <div className="created-banner" role="status">
          <div className="created-banner-main">
            <span className="created-banner-icon" aria-hidden="true">
              <CheckCircleIcon size={21} />
            </span>
            <div className="created-banner-copy">
              <strong>Payment request created</strong>
              <p>
                {createdRequest.description} ·{" "}
                <span className="reference-value">{createdRequest.publicCode}</span>
              </p>
            </div>
          </div>
          <div className="created-banner-actions">
            <button
              type="button"
              className="button button-forest button-sm"
              onClick={() => copyLink(createdRequest.publicCode, createdRequest.description)}
              aria-label={`Copy payment link for ${createdRequest.description}`}
            >
              {copiedCode === createdRequest.publicCode ? (
                <CheckIcon size={15} />
              ) : (
                <CopyIcon size={15} />
              )}
              {copiedCode === createdRequest.publicCode ? "Copied" : "Copy payment link"}
            </button>
            <Link
              href={`/pay/${createdRequest.publicCode}`}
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
              {hydrated
                ? hasFilters
                  ? `Showing ${filtered.length} of ${store.requests.length} requests in this browser.`
                  : `${store.requests.length} requests in this browser demo.`
                : "Loading demo records…"}
            </p>
          </div>
          <span className="table-meta">Amounts in ETB</span>
        </div>

        {hydrated && store.requests.length > 0 ? (
          <div className="requests-toolbar">
            <div className="search-field">
              <SearchIcon size={17} aria-hidden="true" />
              <label className="sr-only" htmlFor="request-search">
                Search by description, code or customer
              </label>
              <input
                id="request-search"
                type="search"
                className="text-input search-input"
                placeholder="Search requests…"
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
                  onClick={() => setStatusFilter(option.key)}
                >
                  {option.label}
                  <span className="filter-chip-count">{filterCounts[option.key]}</span>
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {!hydrated ? (
          <RequestsSkeleton showHeading={false} />
        ) : store.requests.length === 0 ? (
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
        ) : filtered.length === 0 ? (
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
        ) : (
          <div className="table-wrap">
            <table className="data-table responsive-table">
              <caption className="sr-only">Payment requests stored in this browser demo</caption>
              <thead>
                <tr>
                  <th scope="col">Description</th>
                  <th scope="col">Created</th>
                  <th scope="col" className="money">
                    Amount
                  </th>
                  <th scope="col">Submissions</th>
                  <th scope="col">Status</th>
                  <th scope="col">Share link</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((request) => {
                  const effectiveStatus = getEffectiveRequestStatus(request);
                  const wasCopied = copiedCode === request.publicCode;
                  return (
                    <tr key={request.id}>
                      <td className="cell-primary" data-label="Request">
                        <strong>{request.description}</strong>
                        <small>
                          Code: <span className="reference-value">{request.publicCode}</span>
                        </small>
                      </td>
                      <td data-label="Created">{formatDate(request.createdAt)}</td>
                      <td className="money" data-label="Amount">
                        {formatETB(request.amountMinor)}
                      </td>
                      <td data-label="Submissions">{request.submissions.length}</td>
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

export function DemoRequestsView() {
  return (
    <Suspense
      fallback={
        <AppShell
          active="requests"
          title="Payment requests"
          description="Copy a link and open it in another tab of this browser."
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
      <DemoRequestsContent />
    </Suspense>
  );
}
