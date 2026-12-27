"use client";

import { type FormEvent, useCallback, useEffect, useState } from "react";
import { AppShell } from "@/components/app-shell";
import {
  BanknoteIcon,
  CircleAlertIcon,
  PlusIcon,
  SearchIcon,
  XIcon,
} from "@/components/icons";
import { EmptyState } from "@/components/ui/empty-state";
import { Toast } from "@/components/ui/toast";
import {
  formatLocalDateTime,
  formatMoneyMinor,
  getApiErrorMessage,
  parseDecimalToMinorUnits,
} from "@/lib/payments/format";
import type { LiveMerchantContext } from "@/lib/payments/server-page";
import type {
  PaginatedResult,
  ReportsSummaryDTO,
  TransactionDTO,
} from "@/lib/payments/service";

type TypeFilter = "all" | "income" | "expense";
type SourceFilter = "all" | "manual" | "receipt" | "payment_provider";

const TYPE_OPTIONS: ReadonlyArray<{ key: TypeFilter; label: string }> = [
  { key: "all", label: "All" },
  { key: "income", label: "Income" },
  { key: "expense", label: "Expense" },
];

const SOURCE_LABELS: Record<TransactionDTO["source"], string> = {
  manual: "Manual",
  receipt: "Receipt",
  payment_provider: "Provider",
};

const PAGE_SIZE = 20;

function toUtcStartIso(dateStr: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  return `${dateStr}T00:00:00.000Z`;
}

function toUtcEndIso(dateStr: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  return `${dateStr}T23:59:59.999Z`;
}

function localDateTimeToUtcIso(localValue: string): string | null {
  const trimmed = localValue.trim();
  if (!trimmed) return null;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

export function LiveTransactionsView({ context }: { context: LiveMerchantContext }) {
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>("all");
  const [searchInput, setSearchInput] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [page, setPage] = useState(1);

  const [result, setResult] = useState<PaginatedResult<TransactionDTO> | null>(null);
  const [summary, setSummary] = useState<ReportsSummaryDTO | null>(null);
  const [pendingCount, setPendingCount] = useState<number | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [txType, setTxType] = useState<"income" | "expense">("expense");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("");
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState("ETB");
  const [occurredAt, setOccurredAt] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const txParams = new URLSearchParams({
        page: String(page),
        pageSize: String(PAGE_SIZE),
      });
      const summaryParams = new URLSearchParams();

      if (typeFilter !== "all") txParams.set("type", typeFilter);
      if (sourceFilter !== "all") txParams.set("source", sourceFilter);
      if (appliedQuery) txParams.set("q", appliedQuery);

      const fromIso = toUtcStartIso(fromDate);
      const toIso = toUtcEndIso(toDate);
      if (fromIso && toIso && Date.parse(fromIso) > Date.parse(toIso)) {
        setError("'From' date must be on or before 'To' date.");
        setLoading(false);
        return;
      }
      if (fromIso) {
        txParams.set("from", fromIso);
        summaryParams.set("from", fromIso);
      }
      if (toIso) {
        txParams.set("to", toIso);
        summaryParams.set("to", toIso);
      }

      const summaryUrl = summaryParams.toString()
        ? `/api/reports/summary?${summaryParams.toString()}`
        : "/api/reports/summary";

      const [txRes, summaryRes, pendingRes] = await Promise.all([
        fetch(`/api/transactions?${txParams.toString()}`, { cache: "no-store" }),
        fetch(summaryUrl, { cache: "no-store" }),
        fetch("/api/payment-submissions?status=pending_review&page=1&pageSize=1", {
          cache: "no-store",
        }),
      ]);

      const [txJson, summaryJson, pendingJson] = await Promise.all([
        txRes.json().catch(() => null),
        summaryRes.json().catch(() => null),
        pendingRes.json().catch(() => null),
      ]);

      if (!txRes.ok) {
        setError(getApiErrorMessage(txJson, "We couldn't load transactions."));
        return;
      }

      setResult(txJson as PaginatedResult<TransactionDTO>);
      if (summaryRes.ok) {
        setSummary(summaryJson as ReportsSummaryDTO);
      } else {
        setSummary(null);
      }
      if (pendingRes.ok) {
        setPendingCount((pendingJson as PaginatedResult<unknown>).total);
      }
    } catch {
      setError("We couldn't reach the server. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }, [page, typeFilter, sourceFilter, appliedQuery, fromDate, toDate]);

  useEffect(() => {
    void load();
  }, [load]);

  function handleSearchSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(1);
    setAppliedQuery(searchInput.trim());
  }

  function clearFilters() {
    setTypeFilter("all");
    setSourceFilter("all");
    setSearchInput("");
    setAppliedQuery("");
    setFromDate("");
    setToDate("");
    setPage(1);
  }

  async function handleCreateTransaction(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setFormError(null);

    const trimmedDesc = description.trim();
    if (!trimmedDesc) {
      setFormError("Add a short description for this transaction.");
      return;
    }

    const normalizedCurrency = currency.trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(normalizedCurrency)) {
      setFormError("Currency must be a 3-letter uppercase ISO code (e.g. ETB).");
      return;
    }

    const parsedAmount = parseDecimalToMinorUnits(amount, normalizedCurrency);
    if (!parsedAmount.ok) {
      setFormError(parsedAmount.message);
      return;
    }

    const occurredIso = occurredAt ? localDateTimeToUtcIso(occurredAt) : null;
    if (occurredAt && !occurredIso) {
      setFormError("Enter a valid date and time.");
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch("/api/transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          transactionType: txType,
          description: trimmedDesc,
          category: category.trim() || null,
          amountMinor: parsedAmount.minor,
          currency: normalizedCurrency,
          occurredAt: occurredIso,
        }),
      });
      const payload: unknown = await response.json().catch(() => null);

      if (!response.ok) {
        setFormError(getApiErrorMessage(payload, "We couldn't save this transaction."));
        return;
      }

      setDescription("");
      setCategory("");
      setAmount("");
      setOccurredAt("");
      setFormOpen(false);
      setPage(1);
      setToast(
        `Recorded manual ${txType} of ${formatMoneyMinor(parsedAmount.minor, normalizedCurrency)}.`,
      );
      await load();
    } catch {
      setFormError("We couldn't reach the server. Check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  }

  const items = result?.items ?? [];
  const hasActiveFilters =
    typeFilter !== "all" ||
    sourceFilter !== "all" ||
    Boolean(appliedQuery) ||
    Boolean(fromDate) ||
    Boolean(toDate);

  return (
    <AppShell
      active="transactions"
      mode="live"
      merchantName={context.merchant.displayName}
      merchantSubtitle={context.merchant.businessType ?? "Merchant workspace"}
      userName={context.user.displayName ?? context.user.email ?? "Merchant owner"}
      userSubtitle={context.user.email ?? "Signed in"}
      title="Transactions"
      description="Recorded income and expenses calculated from persisted integer minor-unit totals."
      pendingCount={pendingCount}
      action={
        <button
          type="button"
          className="button button-primary"
          onClick={() => {
            setFormOpen((open) => !open);
            setFormError(null);
          }}
        >
          {formOpen ? <XIcon size={17} /> : <PlusIcon size={17} />}
          {formOpen ? "Close form" : "Add transaction"}
        </button>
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

      {formOpen ? (
        <section className="panel ledger-form-panel" aria-labelledby="manual-tx-title">
          <div className="panel-heading">
            <div>
              <h2 id="manual-tx-title">Record manual transaction</h2>
              <p>Saved with source “Manual”. Manual entries are distinct from provider-verified payments.</p>
            </div>
          </div>

          <form className="ledger-form" onSubmit={handleCreateTransaction} noValidate>
            {formError ? (
              <div className="form-error-banner" role="alert">
                <CircleAlertIcon size={17} aria-hidden="true" />
                <span>{formError}</span>
              </div>
            ) : null}

            <div className="ledger-form-grid">
              <div className="field">
                <label className="field-label" htmlFor="tx-type">
                  Type
                </label>
                <select
                  id="tx-type"
                  className="text-input"
                  value={txType}
                  onChange={(event) => setTxType(event.target.value as "income" | "expense")}
                  disabled={submitting}
                >
                  <option value="expense">Expense</option>
                  <option value="income">Income</option>
                </select>
              </div>

              <div className="field">
                <label className="field-label" htmlFor="tx-amount">
                  Amount
                </label>
                <input
                  id="tx-amount"
                  className="text-input"
                  type="text"
                  inputMode="decimal"
                  placeholder="0.00"
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  disabled={submitting}
                  required
                />
              </div>

              <div className="field">
                <label className="field-label" htmlFor="tx-currency">
                  Currency
                </label>
                <input
                  id="tx-currency"
                  className="text-input"
                  type="text"
                  maxLength={3}
                  value={currency}
                  onChange={(event) => setCurrency(event.target.value.toUpperCase())}
                  disabled={submitting}
                  required
                />
              </div>

              <div className="field ledger-form-wide">
                <label className="field-label" htmlFor="tx-description">
                  Description
                </label>
                <input
                  id="tx-description"
                  className="text-input"
                  type="text"
                  maxLength={200}
                  placeholder="e.g. Paper cups supply"
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  disabled={submitting}
                  required
                />
              </div>

              <div className="field">
                <label className="field-label" htmlFor="tx-category">
                  Category
                  <span className="field-optional">Optional</span>
                </label>
                <input
                  id="tx-category"
                  className="text-input"
                  type="text"
                  maxLength={80}
                  placeholder="e.g. Supplies"
                  value={category}
                  onChange={(event) => setCategory(event.target.value)}
                  disabled={submitting}
                />
              </div>

              <div className="field">
                <label className="field-label" htmlFor="tx-occurred">
                  Occurred at
                  <span className="field-optional">Optional</span>
                </label>
                <input
                  id="tx-occurred"
                  className="text-input"
                  type="datetime-local"
                  value={occurredAt}
                  onChange={(event) => setOccurredAt(event.target.value)}
                  disabled={submitting}
                />
              </div>
            </div>

            <div className="form-actions">
              <button type="submit" className="button button-forest" disabled={submitting}>
                {submitting ? "Saving…" : "Save transaction"}
              </button>
              <button
                type="button"
                className="button button-secondary"
                disabled={submitting}
                onClick={() => {
                  setFormOpen(false);
                  setFormError(null);
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        </section>
      ) : null}

      <section className="ledger-summary-section" aria-label="Deterministic transaction summaries">
        {summary && summary.byCurrency.length > 0 ? (
          summary.byCurrency.map((bucket) => (
            <div className="panel ledger-summary-card" key={bucket.currency}>
              <div className="ledger-summary-header">
                <h2>{bucket.currency} summary</h2>
                <span className="table-meta">
                  {bucket.transactionCount}{" "}
                  {bucket.transactionCount === 1 ? "transaction" : "transactions"}
                </span>
              </div>
              <div className="ledger-summary-grid">
                <div>
                  <small>Total income</small>
                  <strong>{formatMoneyMinor(bucket.incomeMinor, bucket.currency)}</strong>
                </div>
                <div>
                  <small>Total expenses</small>
                  <strong>{formatMoneyMinor(bucket.expenseMinor, bucket.currency)}</strong>
                </div>
                <div>
                  <small>Net</small>
                  <strong>{formatMoneyMinor(bucket.netMinor, bucket.currency)}</strong>
                </div>
              </div>
              <p className="field-hint">
                Income sources — Manual: {formatMoneyMinor(bucket.manualIncomeMinor, bucket.currency)}{" "}
                · Provider: {formatMoneyMinor(bucket.providerIncomeMinor, bucket.currency)} ·
                Receipt: {formatMoneyMinor(bucket.receiptIncomeMinor, bucket.currency)}
              </p>
            </div>
          ))
        ) : (
          <div className="panel ledger-summary-card">
            <div className="ledger-summary-header">
              <h2>Summary</h2>
              <span className="table-meta">Integer minor-unit totals</span>
            </div>
            <p className="field-hint">
              {loading
                ? "Calculating totals…"
                : "No transactions match the selected date range yet."}
            </p>
          </div>
        )}
      </section>

      <section className="panel" aria-labelledby="transactions-table-title">
        <div className="panel-heading">
          <div>
            <h2 id="transactions-table-title">Ledger</h2>
            <p>
              {result
                ? `${result.total} ${result.total === 1 ? "record" : "records"}`
                : "Loading transactions…"}
            </p>
          </div>
          <span className="table-meta">Calculated from PostgreSQL</span>
        </div>

        <div className="ledger-toolbar">
          <div className="filter-chips" role="group" aria-label="Filter transactions by type">
            {TYPE_OPTIONS.map((option) => (
              <button
                key={option.key}
                type="button"
                className="filter-chip"
                aria-pressed={typeFilter === option.key}
                onClick={() => {
                  setTypeFilter(option.key);
                  setPage(1);
                }}
              >
                {option.label}
              </button>
            ))}
          </div>

          <form className="ledger-search-form" onSubmit={handleSearchSubmit}>
            <div className="search-field">
              <SearchIcon size={17} aria-hidden="true" />
              <label className="sr-only" htmlFor="tx-search">
                Search descriptions
              </label>
              <input
                id="tx-search"
                type="search"
                className="text-input search-input"
                placeholder="Search description…"
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                autoComplete="off"
              />
              {searchInput ? (
                <button
                  type="button"
                  className="search-clear"
                  aria-label="Clear search"
                  onClick={() => {
                    setSearchInput("");
                    setAppliedQuery("");
                    setPage(1);
                  }}
                >
                  <XIcon size={15} />
                </button>
              ) : null}
            </div>
            <button type="submit" className="button button-secondary button-sm">
              Search
            </button>
          </form>
        </div>

        <div className="ledger-secondary-filters">
          <div className="field ledger-inline-field">
            <label className="field-label" htmlFor="tx-source-filter">
              Source
            </label>
            <select
              id="tx-source-filter"
              className="text-input"
              value={sourceFilter}
              onChange={(event) => {
                setSourceFilter(event.target.value as SourceFilter);
                setPage(1);
              }}
            >
              <option value="all">All sources</option>
              <option value="manual">Manual</option>
              <option value="receipt">Receipt</option>
              <option value="payment_provider">Provider</option>
            </select>
          </div>

          <div className="field ledger-inline-field">
            <label className="field-label" htmlFor="tx-from-date">
              From
            </label>
            <input
              id="tx-from-date"
              type="date"
              className="text-input"
              value={fromDate}
              onChange={(event) => {
                setFromDate(event.target.value);
                setPage(1);
              }}
            />
          </div>

          <div className="field ledger-inline-field">
            <label className="field-label" htmlFor="tx-to-date">
              To
            </label>
            <input
              id="tx-to-date"
              type="date"
              className="text-input"
              value={toDate}
              onChange={(event) => {
                setToDate(event.target.value);
                setPage(1);
              }}
            />
          </div>

          {hasActiveFilters ? (
            <button
              type="button"
              className="button button-secondary button-sm ledger-clear-btn"
              onClick={clearFilters}
            >
              Clear filters
            </button>
          ) : null}
        </div>

        {loading ? (
          <p className="field-hint" style={{ paddingBlock: "1.5rem" }}>
            Loading transactions…
          </p>
        ) : items.length === 0 ? (
          <EmptyState
            icon={BanknoteIcon}
            tone="neutral"
            title={hasActiveFilters ? "No matching transactions" : "No transactions yet"}
            description={
              hasActiveFilters
                ? "Try adjusting your search or date filters."
                : "Manually confirm a payment submission or add a manual transaction above."
            }
            action={
              hasActiveFilters ? (
                <button type="button" className="button button-secondary" onClick={clearFilters}>
                  Clear filters
                </button>
              ) : (
                <button
                  type="button"
                  className="button button-primary"
                  onClick={() => setFormOpen(true)}
                >
                  <PlusIcon size={17} />
                  Add transaction
                </button>
              )
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table responsive-table">
                <caption className="sr-only">Merchant transactions ledger</caption>
                <thead>
                  <tr>
                    <th scope="col">Description</th>
                    <th scope="col">Type</th>
                    <th scope="col">Source</th>
                    <th scope="col">Occurred</th>
                    <th scope="col" className="money">
                      Amount
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((tx) => {
                    const signedMinor =
                      tx.transactionType === "expense" ? -tx.amountMinor : tx.amountMinor;
                    return (
                      <tr key={tx.id}>
                        <td className="cell-primary" data-label="Description">
                          <strong>{tx.description}</strong>
                          <small>{tx.category || "Uncategorized"}</small>
                        </td>
                        <td data-label="Type">
                          <span
                            className={`status-badge ${tx.transactionType === "income" ? "status-manually_confirmed" : "status-rejected"}`}
                          >
                            <span>{tx.transactionType === "income" ? "Income" : "Expense"}</span>
                          </span>
                        </td>
                        <td data-label="Source">{SOURCE_LABELS[tx.source]}</td>
                        <td data-label="Occurred">
                          <time dateTime={tx.occurredAt}>
                            {formatLocalDateTime(tx.occurredAt)}
                          </time>
                        </td>
                        <td className="money" data-label="Amount">
                          {formatMoneyMinor(signedMinor, tx.currency)}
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

      <Toast message={toast} onDismiss={() => setToast(null)} />
    </AppShell>
  );
}
