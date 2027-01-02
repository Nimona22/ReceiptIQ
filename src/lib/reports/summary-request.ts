import { getApiErrorMessage } from "../payments/format";
import type { PaginatedResult, ReportsSummaryDTO } from "../payments/service";

export type ReportsFetchInit = {
  cache?: "no-store";
  signal?: AbortSignal;
};

export type ReportsFetch = (input: string, init?: ReportsFetchInit) => Promise<Response>;

export type ReportsSummaryLoadHandlers = {
  onSuccess: (summary: ReportsSummaryDTO, pendingCount?: number) => void;
  onError: (message: string) => void;
  onSettled: () => void;
};

const PENDING_SUBMISSIONS_URL = "/api/payment-submissions?status=pending_review&page=1&pageSize=1";
const SUMMARY_ERROR_MESSAGE = "We couldn't load the financial summary.";
const NETWORK_ERROR_MESSAGE = "We couldn't reach the server. Check your connection and try again.";

type ActiveRequest = {
  sequence: number;
  controller: AbortController;
};

/**
 * Coordinates Reports summary requests so only the most recent request can
 * update UI state. Previous requests are aborted and stale responses are
 * ignored even if the network layer resolves them after abort.
 */
export class ReportsSummaryRequester {
  private sequence = 0;
  private active: ActiveRequest | null = null;

  constructor(private readonly fetchImpl: ReportsFetch = (input, init) => fetch(input, init)) {}

  async load(queryString: string, handlers: ReportsSummaryLoadHandlers): Promise<void> {
    const request: ActiveRequest = {
      sequence: ++this.sequence,
      controller: new AbortController(),
    };
    const previous = this.active;
    this.active = request;
    previous?.controller.abort();

    const isCurrent = () =>
      this.active === request &&
      this.sequence === request.sequence &&
      !request.controller.signal.aborted;

    const { signal } = request.controller;
    const summaryUrl = queryString ? `/api/reports/summary?${queryString}` : "/api/reports/summary";

    try {
      const [summaryRes, pendingRes] = await Promise.all([
        this.fetchImpl(summaryUrl, { cache: "no-store", signal }),
        this.fetchImpl(PENDING_SUBMISSIONS_URL, { cache: "no-store", signal }),
      ]);
      if (!isCurrent()) return;

      const [summaryJson, pendingJson] = await Promise.all([
        summaryRes.json().catch(() => null),
        pendingRes.json().catch(() => null),
      ]);
      if (!isCurrent()) return;

      if (!summaryRes.ok) {
        handlers.onError(getApiErrorMessage(summaryJson, SUMMARY_ERROR_MESSAGE));
        return;
      }

      handlers.onSuccess(
        summaryJson as ReportsSummaryDTO,
        pendingRes.ok ? (pendingJson as PaginatedResult<unknown>).total : undefined,
      );
    } catch {
      if (!isCurrent()) return;
      handlers.onError(NETWORK_ERROR_MESSAGE);
    } finally {
      if (isCurrent()) {
        this.active = null;
        handlers.onSettled();
      }
    }
  }

  cancel(): void {
    this.sequence += 1;
    const previous = this.active;
    this.active = null;
    previous?.controller.abort();
  }
}
