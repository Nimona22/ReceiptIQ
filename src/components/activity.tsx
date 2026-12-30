import Link from "next/link";
import { useState } from "react";
import { ArrowRightIcon, BanknoteIcon, ReceiptTextIcon } from "@/components/icons";
import { StatusBadge } from "@/components/status-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { type DemoStore, formatDate, formatETB, getEffectiveRequestStatus } from "@/lib/demo-store";
import { formatLocalDateTime, formatMoneyMinor, getEffectiveStatus } from "@/lib/payments/format";
import type { PaymentRequestDTO, TransactionDTO } from "@/lib/payments/service";

export function Activity({ store, hydrated }: { store: DemoStore; hydrated: boolean }) {
  const [transactions, setTransactions] = useState(false);
  const Icon = transactions ? BanknoteIcon : ReceiptTextIcon;
  const requests = new Map(store.requests.map((request) => [request.id, request]));
  const rows = transactions
    ? store.transactions.map((entry) => ({
        ...entry,
        date: entry.occurredAt,
        detail: {
          manual: "Manual entry",
          receipt: "Receipt",
          payment_provider: "Payment provider",
        }[entry.source],
        status: requests.get(entry.paymentRequestId)?.status,
      }))
    : [...store.requests]
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
        .slice(0, 4)
        .map((request) => ({
          ...request,
          date: request.createdAt,
          detail: `${request.submissions.length} ${request.submissions.length === 1 ? "submission" : "submissions"}`,
          status: getEffectiveRequestStatus(request),
        }));

  return (
    <section className="panel activity" aria-label="Payment activity">
      <div className="activity-heading">
        <div role="group" aria-label="Show activity">
          <button aria-pressed={!transactions} onClick={() => setTransactions(false)}>
            Recent requests
          </button>
          <button aria-pressed={transactions} onClick={() => setTransactions(true)}>
            Transactions
          </button>
        </div>
        <Link href={transactions ? "/review" : "/requests"} className="text-link">
          {transactions ? "Reviews" : "View all"} <ArrowRightIcon size={16} />
        </Link>
      </div>
      {!hydrated ? (
        <div className="list-skeleton" aria-hidden="true">
          {[1, 2, 3].map((id) => (
            <span className="skeleton skeleton-row" key={id} />
          ))}
        </div>
      ) : rows.length ? (
        <table className="data-table activity-table">
          <caption className="sr-only">
            {transactions ? "Recorded transactions" : "Recent payment requests"}
          </caption>
          <thead>
            <tr>
              <th scope="col">Description</th>
              <th scope="col">{transactions ? "Recorded" : "Created"}</th>
              <th scope="col">Request status</th>
              <th scope="col" className="money">
                Amount
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td>
                  <div className="activity-title">
                    <Icon size={19} />
                    <div>
                      <strong>{row.description}</strong>
                      <small>{row.detail}</small>
                    </div>
                  </div>
                </td>
                <td>
                  <time dateTime={row.date}>{formatDate(row.date)}</time>
                </td>
                <td>{row.status ? <StatusBadge status={row.status} /> : "Unavailable"}</td>
                <td className="money">{formatETB(row.amountMinor)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <EmptyState
          icon={Icon}
          title={transactions ? "No recorded income yet" : "No payment requests yet"}
          description={
            transactions
              ? "Manually confirmed payments will appear here."
              : "Create a request to collect a customer reference."
          }
        />
      )}
    </section>
  );
}

const SOURCE_LABELS: Record<TransactionDTO["source"], string> = {
  manual: "Manual entry",
  receipt: "Receipt",
  payment_provider: "Payment provider",
};

export function LiveActivity({
  requests,
  transactions,
  loading,
}: {
  requests: ReadonlyArray<PaymentRequestDTO>;
  transactions: ReadonlyArray<TransactionDTO>;
  loading: boolean;
}) {
  const [showTransactions, setShowTransactions] = useState(false);
  const Icon = showTransactions ? BanknoteIcon : ReceiptTextIcon;

  const rows = showTransactions
    ? transactions.map((entry) => ({
        id: entry.id,
        description: entry.description,
        date: entry.occurredAt,
        detail: `${SOURCE_LABELS[entry.source]} · ${entry.transactionType === "income" ? "Income" : "Expense"}`,
        status: null as PaymentRequestDTO["status"] | null,
        sourceBadge:
          entry.source === "payment_provider"
            ? ("verified" as const)
            : entry.source === "manual"
              ? ("manually_confirmed" as const)
              : null,
        amountMinor: entry.amountMinor,
        currency: entry.currency,
      }))
    : requests.map((request) => ({
        id: request.id,
        description: request.description,
        date: request.createdAt,
        detail: request.publicCode,
        status: getEffectiveStatus(request.status, request.expiresAt),
        sourceBadge: null,
        amountMinor: request.amountMinor,
        currency: request.currency,
      }));

  return (
    <section className="panel activity" aria-label="Payment activity">
      <div className="activity-heading">
        <div role="group" aria-label="Show activity">
          <button aria-pressed={!showTransactions} onClick={() => setShowTransactions(false)}>
            Recent requests
          </button>
          <button aria-pressed={showTransactions} onClick={() => setShowTransactions(true)}>
            Transactions
          </button>
        </div>
        <Link href={showTransactions ? "/review" : "/requests"} className="text-link">
          {showTransactions ? "Reviews" : "View all"} <ArrowRightIcon size={16} />
        </Link>
      </div>
      {loading ? (
        <div className="list-skeleton" aria-hidden="true">
          {[1, 2, 3].map((id) => (
            <span className="skeleton skeleton-row" key={id} />
          ))}
        </div>
      ) : rows.length ? (
        <table className="data-table activity-table">
          <caption className="sr-only">
            {showTransactions ? "Recorded transactions" : "Recent payment requests"}
          </caption>
          <thead>
            <tr>
              <th scope="col">Description</th>
              <th scope="col">{showTransactions ? "Recorded" : "Created"}</th>
              <th scope="col">{showTransactions ? "Source" : "Request status"}</th>
              <th scope="col" className="money">
                Amount
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td>
                  <div className="activity-title">
                    <Icon size={19} />
                    <div>
                      <strong>{row.description}</strong>
                      <small>{row.detail}</small>
                    </div>
                  </div>
                </td>
                <td>
                  <time dateTime={row.date}>{formatLocalDateTime(row.date)}</time>
                </td>
                <td>
                  {row.status ? (
                    <StatusBadge status={row.status} />
                  ) : row.sourceBadge ? (
                    <StatusBadge status={row.sourceBadge} />
                  ) : (
                    "Receipt"
                  )}
                </td>
                <td className="money">{formatMoneyMinor(row.amountMinor, row.currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <EmptyState
          icon={Icon}
          title={showTransactions ? "No recorded transactions yet" : "No payment requests yet"}
          description={
            showTransactions
              ? "Manually confirmed payments will appear here."
              : "Create a request to collect a customer reference."
          }
        />
      )}
    </section>
  );
}
