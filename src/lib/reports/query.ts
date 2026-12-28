export type ReportFilterValues = {
  currency: string;
  fromDate: string;
  toDate: string;
};

export type BuiltReportQuery =
  | {
      ok: true;
      queryString: string;
      normalizedCurrency: string | null;
      fromIso: string | null;
      toIso: string | null;
      hasActiveFilters: boolean;
    }
  | { ok: false; message: string };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const CURRENCY_RE = /^[A-Z]{3}$/;

export function isValidIsoDateOnly(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const parts = value.split("-");
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return false;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

export function buildReportsSummaryQuery(filters: ReportFilterValues): BuiltReportQuery {
  const rawCurrency = filters.currency.trim().toUpperCase();
  const rawFrom = filters.fromDate.trim();
  const rawTo = filters.toDate.trim();

  if (rawCurrency && !CURRENCY_RE.test(rawCurrency)) {
    return {
      ok: false,
      message: "Currency must be a 3-letter uppercase ISO code (e.g. ETB, USD).",
    };
  }

  if (rawFrom && !isValidIsoDateOnly(rawFrom)) {
    return { ok: false, message: "Enter a valid start date (YYYY-MM-DD)." };
  }

  if (rawTo && !isValidIsoDateOnly(rawTo)) {
    return { ok: false, message: "Enter a valid end date (YYYY-MM-DD)." };
  }

  const fromIso = rawFrom ? `${rawFrom}T00:00:00.000Z` : null;
  const toIso = rawTo ? `${rawTo}T23:59:59.999Z` : null;

  if (fromIso && toIso && Date.parse(fromIso) > Date.parse(toIso)) {
    return {
      ok: false,
      message: "'From' date must be on or before 'To' date.",
    };
  }

  const params = new URLSearchParams();
  if (rawCurrency) params.set("currency", rawCurrency);
  if (fromIso) params.set("from", fromIso);
  if (toIso) params.set("to", toIso);

  const queryString = params.toString();
  return {
    ok: true,
    queryString,
    normalizedCurrency: rawCurrency || null,
    fromIso,
    toIso,
    hasActiveFilters: Boolean(rawCurrency || fromIso || toIso),
  };
}

export function hasActiveReportFilters(filters: ReportFilterValues): boolean {
  return Boolean(filters.currency.trim() || filters.fromDate.trim() || filters.toDate.trim());
}

export function formatReportFilterSummary(filters: {
  currency: string | null;
  from: string | null;
  to: string | null;
}): string {
  const parts: string[] = [];
  if (filters.currency) parts.push(`Currency: ${filters.currency}`);
  if (filters.from && filters.to) {
    parts.push(`Range: ${filters.from.slice(0, 10)} to ${filters.to.slice(0, 10)}`);
  } else if (filters.from) {
    parts.push(`From: ${filters.from.slice(0, 10)}`);
  } else if (filters.to) {
    parts.push(`To: ${filters.to.slice(0, 10)}`);
  }
  return parts.join(" · ");
}

export function getPresetDateRange(
  preset: "this_month" | "last_30_days" | "this_year" | "all_time",
  now: Date = new Date(),
): { fromDate: string; toDate: string } {
  if (preset === "all_time") return { fromDate: "", toDate: "" };

  const formatDate = (date: Date) => {
    const year = date.getUTCFullYear();
    const month = String(date.getUTCMonth() + 1).padStart(2, "0");
    const day = String(date.getUTCDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  };

  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

  if (preset === "this_month") {
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    return { fromDate: formatDate(start), toDate: formatDate(end) };
  }

  if (preset === "last_30_days") {
    const start = new Date(end.getTime() - 29 * 24 * 60 * 60 * 1000);
    return { fromDate: formatDate(start), toDate: formatDate(end) };
  }

  const start = new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
  return { fromDate: formatDate(start), toDate: formatDate(end) };
}
