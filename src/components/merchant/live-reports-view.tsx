"use client";

import Link from "next/link";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { AppShell } from "@/components/app-shell";
import {
  BanknoteIcon,
  CircleAlertIcon,
  InfoIcon,
  SearchIcon,
  ShieldCheckIcon,
  TrendingUpIcon,
  UserCheckIcon,
} from "@/components/icons";
import { EmptyState } from "@/components/ui/empty-state";
import { formatMoneyMinor, getApiErrorMessage } from "@/lib/payments/format";
import type { LiveMerchantContext } from "@/lib/payments/server-page";
import type { PaginatedResult, ReportsSummaryDTO } from "@/lib/payments/service";
import {
  buildReportsSummaryQuery,
  formatReportFilterSummary,
  getPresetDateRange,
  hasActiveReportFilters,
  type ReportFilterValues,
} from "@/lib/reports/query";

type DatePreset = "all_time" | "this_month" | "last_30_days" | "this_year";

const PRESET_OPTIONS: ReadonlyArray<{ key: DatePreset; label: string }> = [
  { key: "all_time", label: "All time" },
  { key: "this_month", label: "This month" },
  { key: "last_30_days", label: "Last 30 days" },
  { key: "this_year", label: "This year" },
];

const EMPTY_FILTERS: ReportFilterValues = {
  currency: "",
  fromDate: "",
  toDate: "",
};

function ReportsSkeleton() {
  return (
    <div className="reports-grid" aria-busy="true">
      <span className="sr-only" role="status">
        Loading financial summary…
      </span>
      <div className="panel ledger-summary-card" aria-hidden="true">
        <span className="skeleton skeleton-line skeleton-w-35" />
        <div className="reports-kpi-grid">
          <span className="skeleton skeleton-stat" />
          <span className="skeleton skeleton-stat" />
          <span className="skeleton skeleton-stat" />
          <span className="skeleton skeleton-stat" />
        </div>
        <span className="skeleton skeleton-line" />
        <span className="skeleton skeleton-line skeleton-line-short" />
      </div>
    </div>
  );
}

export function LiveReportsView({ context }: { context: LiveMerchantContext }) {
  const [draftFilters, setDraftFilters] = useState<ReportFilterValues>(EMPTY_FILTERS);
  const [appliedFilters, setAppliedFilters] = useState<ReportFilterValues>(EMPTY_FILTERS);
  const [activePreset, setActivePreset] = useState<DatePreset | null>("all_time");

  const [summary, setSummary] = useState<ReportsSummaryDTO | null>(null);
  const [pendingCount, setPendingCount] = useState<number | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filterError, setFilterError] = useState<string | null>(null);

  const load = useCallback(async (filtersToApply: ReportFilterValues) => {
    const built = buildReportsSummaryQuery(filtersToApply);
    if (!built.ok) {
      setFilterError(built.message);
      return;
    }

    setFilterError(null);
    setLoading(true);
    setError(null);
    try {
      const summaryUrl = built.queryString
        ? `/api/reports/summary?${built.queryString}`
        : "/api/reports/summary";

      const [summaryRes, pendingRes] = await Promise.all([
        fetch(summaryUrl, { cache: "no-store" }),
        fetch("/api/payment-submissions?status=pending_review&page=1&pageSize=1", {
          cache: "no-store",
        }),
      ]);

      const [summaryJson, pendingJson] = await Promise.all([
        summaryRes.json().catch(() => null),
        pendingRes.json().catch(() => null),
      ]);

      if (!summaryRes.ok) {
        setSummary(null);
        setError(getApiErrorMessage(summaryJson, "We couldn't load the financial summary."));
        return;
      }

      setSummary(summaryJson as ReportsSummaryDTO);
      if (pendingRes.ok) {
        setPendingCount((pendingJson as PaginatedResult<unknown>).total);
      }
    } catch {
      setSummary(null);
      setError("We couldn't reach the server. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(appliedFilters);
  }, [appliedFilters, load]);

  function handleApplyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const built = buildReportsSummaryQuery(draftFilters);
    if (!built.ok) {
      setFilterError(built.message);
      return;
    }
    setFilterError(null);
    setActivePreset(null);
    setAppliedFilters({
      currency: built.normalizedCurrency ?? "",
      fromDate: draftFilters.fromDate.trim(),
      toDate: draftFilters.toDate.trim(),
    });
  }

  function handlePreset(preset: DatePreset) {
    const range = getPresetDateRange(preset);
    const next: ReportFilterValues = {
      currency: draftFilters.currency.trim().toUpperCase(),
      fromDate: range.fromDate,
      toDate: range.toDate,
    };
    const built = buildReportsSummaryQuery(next);
    if (!built.ok) {
      setFilterError(built.message);
      return;
    }
    setFilterError(null);
    setActivePreset(preset);
    setDraftFilters(next);
    setAppliedFilters({
      currency: built.normalizedCurrency ?? "",
      fromDate: next.fromDate,
      toDate: next.toDate,
    });
  }

  function handleClearFilters() {
    setFilterError(null);
    setActivePreset("all_time");
    setDraftFilters(EMPTY_FILTERS);
    setAppliedFilters(EMPTY_FILTERS);
  }

  const isFiltered = hasActiveReportFilters(appliedFilters);
  const filterDescription = summary ? formatReportFilterSummary(summary.filters) : "";

  return (
    <AppShell
      active="reports"
      mode="live"
      merchantName={context.merchant.displayName}
      merchantSubtitle={context.merchant.businessType ?? "Merchant workspace"}
      userName={context.user.displayName ?? context.user.email ?? "Merchant owner"}
      userSubtitle={context.user.email ?? "Signed in"}
      title="Reports"
      description="Deterministic income, expense, and net balance totals calculated from persisted records."
      pendingCount={pendingCount}
      action={
        <Link href="/transactions" className="button button-secondary">
          <BanknoteIcon size={17} />
          View ledger
        </Link>
      }
    >
      <section className="panel reports-filter-panel" aria-labelledby="reports-filters-title">
        <div className="panel-heading">
          <div>
            <h2 id="reports-filters-title">Filters</h2>
            <p>Scope the summary by date range or 3-letter ISO currency code.</p>
          </div>
          <span className="table-meta">UTC date boundaries</span>
        </div>

        <div
          className="filter-chips reports-preset-chips"
          role="group"
          aria-label="Quick date range presets"
        >
          {PRESET_OPTIONS.map((option) => (
            <button
              key={option.key}
              type="button"
              className="filter-chip"
              aria-pressed={activePreset === option.key}
              onClick={() => handlePreset(option.key)}
            >
              {option.label}
            </button>
          ))}
        </div>

        <form
          className="ledger-secondary-filters reports-filter-form"
          onSubmit={handleApplyFilters}
          noValidate
        >
          <div className="field ledger-inline-field">
            <label className="field-label" htmlFor="reports-currency">
              Currency
              <span className="field-optional">Optional</span>
            </label>
            <input
              id="reports-currency"
              type="text"
              className="text-input"
              maxLength={3}
              placeholder="All (e.g. ETB)"
              value={draftFilters.currency}
              onChange={(event) => {
                setFilterError(null);
                setDraftFilters((current) => ({
                  ...current,
                  currency: event.target.value.toUpperCase(),
                }));
              }}
              autoComplete="off"
            />
          </div>

          <div className="field ledger-inline-field">
            <label className="field-label" htmlFor="reports-from">
              From
            </label>
            <input
              id="reports-from"
              type="date"
              className="text-input"
              value={draftFilters.fromDate}
              onChange={(event) => {
                setFilterError(null);
                setActivePreset(null);
                setDraftFilters((current) => ({ ...current, fromDate: event.target.value }));
              }}
            />
          </div>

          <div className="field ledger-inline-field">
            <label className="field-label" htmlFor="reports-to">
              To
            </label>
            <input
              id="reports-to"
              type="date"
              className="text-input"
              value={draftFilters.toDate}
              onChange={(event) => {
                setFilterError(null);
                setActivePreset(null);
                setDraftFilters((current) => ({ ...current, toDate: event.target.value }));
              }}
            />
          </div>

          <div className="reports-filter-actions">
            <button type="submit" className="button button-primary button-sm" disabled={loading}>
              Apply filters
            </button>
            {isFiltered || hasActiveReportFilters(draftFilters) ? (
              <button
                type="button"
                className="button button-secondary button-sm"
                onClick={handleClearFilters}
              >
                Clear filters
              </button>
            ) : null}
          </div>
        </form>

        {filterError ? (
          <p className="field-error reports-filter-error" role="alert">
            <CircleAlertIcon size={15} aria-hidden="true" />
            <span>{filterError}</span>
          </p>
        ) : null}
      </section>

      {error ? (
        <div className="form-error-banner review-feedback" role="alert">
          <CircleAlertIcon size={18} aria-hidden="true" />
          <span className="review-feedback-text">{error}</span>
          <button type="button" className="text-button" onClick={() => void load(appliedFilters)}>
            Retry
          </button>
        </div>
      ) : null}

      {loading ? (
        <ReportsSkeleton />
      ) : error ? null : !summary || summary.byCurrency.length === 0 ? (
        <section className="panel">
          <EmptyState
            icon={isFiltered ? SearchIcon : TrendingUpIcon}
            tone="neutral"
            title={isFiltered ? "No transactions match these filters" : "No financial data yet"}
            description={
              isFiltered
                ? "Try widening the date range or clearing the currency filter."
                : "Manually confirm a payment submission or record a transaction to populate your summary reports."
            }
            action={
              isFiltered ? (
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={handleClearFilters}
                >
                  Clear filters
                </button>
              ) : (
                <div className="workspace-demo-actions">
                  <Link href="/transactions" className="button button-primary">
                    Add manual transaction
                  </Link>
                  <Link href="/review" className="button button-secondary">
                    Open review queue
                  </Link>
                </div>
              )
            }
          />
        </section>
      ) : (
        <div className="reports-grid">
          <div className="reports-status-bar" role="status">
            <span className="reports-status-total">
              <TrendingUpIcon size={17} aria-hidden="true" />
              <span>
                {summary.totalTransactions}{" "}
                {summary.totalTransactions === 1 ? "transaction" : "transactions"} across{" "}
                {summary.byCurrency.length}{" "}
                {summary.byCurrency.length === 1 ? "currency" : "currencies"}
              </span>
            </span>
            {filterDescription ? (
              <span className="table-meta">{filterDescription}</span>
            ) : (
              <span className="table-meta">All time</span>
            )}
          </div>

          {summary.byCurrency.map((bucket) => (
            <section
              className="panel reports-currency-card"
              key={bucket.currency}
              aria-labelledby={`report-currency-${bucket.currency}`}
            >
              <div className="ledger-summary-header">
                <h2 id={`report-currency-${bucket.currency}`}>{bucket.currency} summary</h2>
                <span className="table-meta">
                  {bucket.transactionCount}{" "}
                  {bucket.transactionCount === 1 ? "transaction" : "transactions"}
                </span>
              </div>

              <div className="reports-kpi-grid">
                <div className="reports-kpi">
                  <small>Income</small>
                  <strong>{formatMoneyMinor(bucket.incomeMinor, bucket.currency)}</strong>
                  <span className="reports-kpi-meta">
                    {bucket.incomeCount} {bucket.incomeCount === 1 ? "entry" : "entries"}
                  </span>
                </div>
                <div className="reports-kpi">
                  <small>Expenses</small>
                  <strong>{formatMoneyMinor(bucket.expenseMinor, bucket.currency)}</strong>
                  <span className="reports-kpi-meta">
                    {bucket.expenseCount} {bucket.expenseCount === 1 ? "entry" : "entries"}
                  </span>
                </div>
                <div className="reports-kpi">
                  <small>Net balance</small>
                  <strong>{formatMoneyMinor(bucket.netMinor, bucket.currency)}</strong>
                  <span className="reports-kpi-meta">Income minus expenses</span>
                </div>
                <div className="reports-kpi">
                  <small>Transactions</small>
                  <strong>{bucket.transactionCount}</strong>
                  <span className="reports-kpi-meta">Matched records</span>
                </div>
              </div>

              <div className="table-wrap">
                <table className="data-table responsive-table">
                  <caption className="sr-only">
                    {bucket.currency} income breakdown by source
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Income source</th>
                      <th scope="col">Verification trust level</th>
                      <th scope="col" className="money">
                        Total
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td className="cell-primary" data-label="Income source">
                        <span className="status-badge status-manually_confirmed">
                          <UserCheckIcon size={13} strokeWidth={2.1} aria-hidden="true" />
                          <span>Manual / manually confirmed</span>
                        </span>
                      </td>
                      <td data-label="Verification trust level">
                        Human-recorded entry or review — not bank-verified
                      </td>
                      <td className="money" data-label="Total">
                        {formatMoneyMinor(bucket.manualIncomeMinor, bucket.currency)}
                      </td>
                    </tr>
                    <tr>
                      <td className="cell-primary" data-label="Income source">
                        <span className="status-badge status-submitted">
                          <InfoIcon size={13} strokeWidth={2.1} aria-hidden="true" />
                          <span>Provider source</span>
                        </span>
                      </td>
                      <td data-label="Verification trust level">
                        Source label only; no live provider is connected. Sandbox simulations never
                        add income.
                      </td>
                      <td className="money" data-label="Total">
                        {formatMoneyMinor(bucket.providerIncomeMinor, bucket.currency)}
                      </td>
                    </tr>
                    <tr>
                      <td className="cell-primary" data-label="Income source">
                        <span className="status-badge status-submitted">
                          <InfoIcon size={13} strokeWidth={2.1} aria-hidden="true" />
                          <span>Receipt</span>
                        </span>
                      </td>
                      <td data-label="Verification trust level">
                        Recorded from receipt data — not bank-verified
                      </td>
                      <td className="money" data-label="Total">
                        {formatMoneyMinor(bucket.receiptIncomeMinor, bucket.currency)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>
          ))}
        </div>
      )}

      <p className="helper-note helper-note-inline">
        <ShieldCheckIcon size={15} aria-hidden="true" />
        <span>
          Totals are calculated deterministically from PostgreSQL using integer minor units. Manual
          entries and reviews are separate from provider-source records. Existing provider-source
          records do not prove live settlement. Sandbox simulations do not add records.
        </span>
      </p>
    </AppShell>
  );
}
