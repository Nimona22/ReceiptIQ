"use client";

import { type ChangeEvent, type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { AppShell } from "@/components/app-shell";
import {
  CheckCircleIcon,
  CircleAlertIcon,
  CircleDashedIcon,
  ClockIcon,
  ExternalLinkIcon,
  InboxIcon,
  PlusIcon,
  ReceiptTextIcon,
  ShieldCheckIcon,
  TriangleAlertIcon,
  XCircleIcon,
  XIcon,
  type IconComponent,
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
import type { PaginatedResult } from "@/lib/payments/service";
import type {
  CreateReceiptResponseDTO,
  ReceiptDTO,
  ReceiptDetailResponseDTO,
} from "@/lib/receipts/service";
import {
  ALLOWED_RECEIPT_CONTENT_TYPES,
  MAX_RECEIPT_FILE_SIZE_BYTES,
  type AllowedReceiptContentType,
} from "@/lib/receipts/validation";
import type { ReceiptExtractionStatus } from "@/lib/supabase/database.types";

type StatusFilter = "all" | ReceiptExtractionStatus;

const FILTER_OPTIONS: ReadonlyArray<{ key: StatusFilter; label: string }> = [
  { key: "all", label: "All" },
  { key: "not_started", label: "Not extracted" },
  { key: "needs_review", label: "Needs review" },
  { key: "confirmed", label: "Confirmed" },
  { key: "failed", label: "Failed" },
];

const EXTRACTION_BADGE: Record<
  ReceiptExtractionStatus,
  { label: string; className: string; icon: IconComponent }
> = {
  not_started: {
    label: "Not extracted",
    className: "status-created",
    icon: CircleDashedIcon,
  },
  processing: {
    label: "Processing",
    className: "status-submitted",
    icon: ClockIcon,
  },
  needs_review: {
    label: "Needs review",
    className: "status-pending_review",
    icon: ClockIcon,
  },
  confirmed: {
    label: "Confirmed",
    className: "status-manually_confirmed",
    icon: CheckCircleIcon,
  },
  failed: {
    label: "Failed",
    className: "status-rejected",
    icon: XCircleIcon,
  },
};

type ExtractResponseShape = {
  receipt: ReceiptDTO;
  suggestion: {
    merchantLabel: string | null;
    receiptDate: string | null;
    totalMinor: number | null;
    currency: string | null;
    notes: string | null;
  };
  unconfirmed: true;
};

const ACCEPT_TYPES = ALLOWED_RECEIPT_CONTENT_TYPES.join(",");
const ALLOWED_MIME_SET = new Set<string>(ALLOWED_RECEIPT_CONTENT_TYPES);
const PAGE_SIZE = 20;

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function minorUnitsToDecimalInput(minor: number | null): string {
  if (minor === null) return "";
  const abs = Math.abs(Math.trunc(minor));
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, "0");
  return `${whole}.${frac}`;
}

function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function ReceiptStatusBadge({ status }: { status: ReceiptExtractionStatus }) {
  const { label, className, icon: Icon } = EXTRACTION_BADGE[status];
  return (
    <span className={`status-badge ${className}`}>
      <Icon size={13} strokeWidth={2.1} />
      <span>{label}</span>
    </span>
  );
}

export function LiveReceiptsView({ context }: { context: LiveMerchantContext }) {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<PaginatedResult<ReceiptDTO> | null>(null);
  const [pendingCount, setPendingCount] = useState<number | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Upload form state
  const [uploadOpen, setUploadOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [fileType, setFileType] = useState<AllowedReceiptContentType | null>(null);
  const [uploadLabel, setUploadLabel] = useState("");
  const [uploadDate, setUploadDate] = useState("");
  const [uploadTotal, setUploadTotal] = useState("");
  const [uploadCurrency, setUploadCurrency] = useState("ETB");
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Detail / confirm panel state (signedViewUrl is transient only, never persisted)
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detail, setDetail] = useState<ReceiptDetailResponseDTO | null>(null);
  const [editLabel, setEditLabel] = useState("");
  const [editDate, setEditDate] = useState("");
  const [editTotal, setEditTotal] = useState("");
  const [editCurrency, setEditCurrency] = useState("ETB");
  const [savingDetail, setSavingDetail] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [extractFeedback, setExtractFeedback] = useState<string | null>(null);
  const [unconfirmedSuggestion, setUnconfirmedSuggestion] = useState(false);
  const [suggestionNotes, setSuggestionNotes] = useState<string | null>(null);
  const detailRef = useRef<HTMLElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(PAGE_SIZE),
      });
      if (statusFilter !== "all") params.set("extractionStatus", statusFilter);

      const [receiptsRes, pendingRes] = await Promise.all([
        fetch(`/api/receipts?${params.toString()}`, { cache: "no-store" }),
        fetch("/api/payment-submissions?status=pending_review&page=1&pageSize=1", {
          cache: "no-store",
        }),
      ]);

      const [receiptsJson, pendingJson] = await Promise.all([
        receiptsRes.json().catch(() => null),
        pendingRes.json().catch(() => null),
      ]);

      if (!receiptsRes.ok) {
        setError(getApiErrorMessage(receiptsJson, "We couldn't load receipts."));
        return;
      }

      setResult(receiptsJson as PaginatedResult<ReceiptDTO>);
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

  function resetUploadForm() {
    setFile(null);
    setFileType(null);
    setUploadLabel("");
    setUploadDate("");
    setUploadTotal("");
    setUploadCurrency("ETB");
    setUploadError(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    setUploadError(null);
    const chosen = event.target.files?.[0] ?? null;
    if (!chosen) {
      setFile(null);
      setFileType(null);
      return;
    }

    const normalizedType = chosen.type.trim().toLowerCase();
    if (!ALLOWED_MIME_SET.has(normalizedType)) {
      setFile(null);
      setFileType(null);
      event.target.value = "";
      setUploadError("Only JPEG, PNG, WebP images and PDF files are allowed.");
      return;
    }
    if (chosen.size <= 0) {
      setFile(null);
      setFileType(null);
      event.target.value = "";
      setUploadError("The selected file is empty.");
      return;
    }
    if (chosen.size > MAX_RECEIPT_FILE_SIZE_BYTES) {
      setFile(null);
      setFileType(null);
      event.target.value = "";
      setUploadError("Receipt file must be 5 MB (5,242,880 bytes) or smaller.");
      return;
    }

    setFile(chosen);
    setFileType(normalizedType as AllowedReceiptContentType);
  }

  async function handleUploadSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (uploading) return;
    setUploadError(null);

    if (!file || !fileType) {
      setUploadError("Select a JPEG, PNG, WebP, or PDF receipt file to upload.");
      return;
    }

    let totalMinor: number | null = null;
    let normalizedCurrency: string | null = null;
    if (uploadTotal.trim()) {
      normalizedCurrency = uploadCurrency.trim().toUpperCase();
      if (!/^[A-Z]{3}$/.test(normalizedCurrency)) {
        setUploadError("Currency must be a 3-letter uppercase ISO code (e.g. ETB).");
        return;
      }
      const parsed = parseDecimalToMinorUnits(uploadTotal, normalizedCurrency);
      if (!parsed.ok) {
        setUploadError(parsed.message);
        return;
      }
      totalMinor = parsed.minor;
    } else if (uploadCurrency.trim()) {
      const candidate = uploadCurrency.trim().toUpperCase();
      if (/^[A-Z]{3}$/.test(candidate)) {
        normalizedCurrency = candidate;
      }
    }

    setUploading(true);
    try {
      const createRes = await fetch("/api/receipts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contentType: fileType,
          fileSizeBytes: file.size,
          merchantLabel: uploadLabel.trim() || null,
          receiptDate: uploadDate || null,
          totalMinor,
          currency: totalMinor !== null ? normalizedCurrency : null,
        }),
      });
      const createPayload: unknown = await createRes.json().catch(() => null);

      if (!createRes.ok) {
        const message =
          createRes.status === 503
            ? "Receipt storage is not configured yet. Ask an administrator to set SUPABASE_SECRET_KEY and apply migration 0006."
            : getApiErrorMessage(createPayload, "We couldn't prepare your receipt upload.");
        setUploadError(message);
        return;
      }

      const created = createPayload as CreateReceiptResponseDTO;
      const putRes = await fetch(created.upload.signedUrl, {
        method: "PUT",
        headers: {
          "Content-Type": fileType,
          "x-upsert": "false",
        },
        body: file,
      });

      if (!putRes.ok) {
        setUploadError(
          "Receipt metadata was saved, but uploading the file failed. You can inspect the record below or try uploading again.",
        );
        await load();
        return;
      }

      resetUploadForm();
      setUploadOpen(false);
      setPage(1);
      setToast("Receipt uploaded privately. Confirm the extracted details whenever you're ready.");
      await load();
    } catch {
      setUploadError("We couldn't reach the server. Check your connection and try again.");
    } finally {
      setUploading(false);
    }
  }

  function closeDetail() {
    setSelectedId(null);
    setDetail(null);
    setDetailError(null);
    setExtractFeedback(null);
    setUnconfirmedSuggestion(false);
    setSuggestionNotes(null);
  }

  async function openDetail(receiptId: string) {
    setSelectedId(receiptId);
    setDetail(null);
    setDetailError(null);
    setExtractFeedback(null);
    setUnconfirmedSuggestion(false);
    setSuggestionNotes(null);
    setDetailLoading(true);
    try {
      const response = await fetch(`/api/receipts/${encodeURIComponent(receiptId)}`, {
        cache: "no-store",
      });
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        setDetailError(getApiErrorMessage(payload, "We couldn't load this receipt."));
        return;
      }

      const data = payload as ReceiptDetailResponseDTO;
      setDetail(data);
      setEditLabel(data.receipt.merchantLabel ?? "");
      setEditDate(data.receipt.receiptDate ?? "");
      setEditTotal(minorUnitsToDecimalInput(data.receipt.totalMinor));
      setEditCurrency(data.receipt.currency ?? "ETB");
      window.requestAnimationFrame(() => detailRef.current?.focus());
    } catch {
      setDetailError("We couldn't reach the server. Check your connection and try again.");
    } finally {
      setDetailLoading(false);
    }
  }

  function handleOpenSignedUrl(url: string) {
    if (!isSafeHttpUrl(url)) {
      setDetailError("We couldn't open a safe viewing link for this receipt.");
      return;
    }
    const opened = window.open(url, "_blank", "noopener,noreferrer");
    if (!opened) {
      setDetailError("Your browser blocked the new tab. Allow pop-ups and try again.");
    }
  }

  async function handleConfirmSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail || savingDetail) return;
    setDetailError(null);

    let totalMinor: number | null = null;
    let normalizedCurrency: string | null = null;
    if (editTotal.trim()) {
      normalizedCurrency = editCurrency.trim().toUpperCase();
      if (!/^[A-Z]{3}$/.test(normalizedCurrency)) {
        setDetailError("Currency must be a 3-letter uppercase ISO code (e.g. ETB).");
        return;
      }
      const parsed = parseDecimalToMinorUnits(editTotal, normalizedCurrency);
      if (!parsed.ok) {
        setDetailError(parsed.message);
        return;
      }
      totalMinor = parsed.minor;
    }

    setSavingDetail(true);
    try {
      const response = await fetch(`/api/receipts/${encodeURIComponent(detail.receipt.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          merchantLabel: editLabel.trim() || null,
          receiptDate: editDate || null,
          totalMinor,
          currency: totalMinor !== null ? normalizedCurrency : null,
        }),
      });
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        setDetailError(getApiErrorMessage(payload, "We couldn't save receipt changes."));
        return;
      }

      const updated = payload as ReceiptDTO;
      setDetail((current) => (current ? { ...current, receipt: updated } : null));
      setUnconfirmedSuggestion(false);
      setSuggestionNotes(null);
      setExtractFeedback(null);
      setToast(
        updated.extractionStatus === "confirmed"
          ? "Receipt fields confirmed."
          : "Receipt saved with status Needs review.",
      );
      await load();
    } catch {
      setDetailError("We couldn't reach the server. Check your connection and try again.");
    } finally {
      setSavingDetail(false);
    }
  }

  async function handleExtractSuggestion() {
    if (!detail || extracting || savingDetail) return;
    setDetailError(null);
    setExtractFeedback(null);
    setExtracting(true);
    try {
      const response = await fetch(
        `/api/receipts/${encodeURIComponent(detail.receipt.id)}/extract`,
        {
          method: "POST",
          cache: "no-store",
        },
      );
      const payload: unknown = await response.json().catch(() => null);

      if (!response.ok) {
        const retryAfter = response.headers.get("Retry-After");
        const fallback =
          response.status === 503
            ? "AI extraction is not configured; enter receipt details manually."
            : response.status === 422
              ? "Automatic extraction is unavailable for this file. Enter receipt details manually."
              : response.status === 429
                ? `Too many extraction requests. Please wait ${retryAfter ?? "a moment"} seconds and try again.`
                : "Automatic extraction failed; enter receipt details manually.";
        setExtractFeedback(getApiErrorMessage(payload, fallback));
        setUnconfirmedSuggestion(false);
        setSuggestionNotes(null);
        // Refresh list/detail if the server recorded extraction_status = 'failed'.
        if (response.status !== 503 && response.status !== 429) {
          await load();
          setDetail((current) =>
            current && response.status !== 422
              ? { ...current, receipt: { ...current.receipt, extractionStatus: "failed" } }
              : current,
          );
        }
        return;
      }

      const data = payload as ExtractResponseShape;
      setDetail((current) => (current ? { ...current, receipt: data.receipt } : null));
      setEditLabel(data.suggestion.merchantLabel ?? data.receipt.merchantLabel ?? "");
      setEditDate(data.suggestion.receiptDate ?? data.receipt.receiptDate ?? "");
      setEditTotal(minorUnitsToDecimalInput(data.suggestion.totalMinor ?? data.receipt.totalMinor));
      setEditCurrency(data.suggestion.currency ?? data.receipt.currency ?? "ETB");
      setUnconfirmedSuggestion(true);
      setSuggestionNotes(data.suggestion.notes ?? null);
      setToast("Unconfirmed AI suggestion loaded. Verify against the receipt before confirming.");
      await load();
    } catch {
      setExtractFeedback(
        "We couldn't reach the server for extraction. Enter receipt details manually.",
      );
    } finally {
      setExtracting(false);
    }
  }

  const items = result?.items ?? [];

  return (
    <AppShell
      active="receipts"
      mode="live"
      merchantName={context.merchant.displayName}
      merchantSubtitle={context.merchant.businessType ?? "Merchant workspace"}
      userName={context.user.displayName ?? context.user.email ?? "Merchant owner"}
      userSubtitle={context.user.email ?? "Signed in"}
      title="Receipts"
      description="Store receipts privately and confirm or edit fields with minor-unit precision."
      pendingCount={pendingCount}
      action={
        <button
          type="button"
          className="button button-primary"
          onClick={() => {
            setUploadOpen((open) => !open);
            setUploadError(null);
          }}
        >
          {uploadOpen ? <XIcon size={17} /> : <PlusIcon size={17} />}
          {uploadOpen ? "Close upload" : "Upload receipt"}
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

      {uploadOpen ? (
        <section className="panel ledger-form-panel" aria-labelledby="upload-receipt-title">
          <div className="panel-heading">
            <div>
              <h2 id="upload-receipt-title">Upload private receipt</h2>
              <p>
                JPEG, PNG, WebP, or PDF up to 5 MB. Uploaded receipts are stored privately and never
                automatically mark a payment verified.
              </p>
            </div>
          </div>

          <form className="ledger-form" onSubmit={handleUploadSubmit} noValidate>
            {uploadError ? (
              <div className="form-error-banner" role="alert">
                <CircleAlertIcon size={17} aria-hidden="true" />
                <span>{uploadError}</span>
              </div>
            ) : null}

            <div className="field">
              <label className="field-label" htmlFor="receipt-file">
                Receipt file
              </label>
              <input
                ref={fileInputRef}
                id="receipt-file"
                type="file"
                className="text-input evidence-file-input"
                accept={ACCEPT_TYPES}
                onChange={handleFileChange}
                disabled={uploading}
                required
              />
              {file ? (
                <div className="evidence-file-summary">
                  <span className="evidence-file-meta">
                    <ReceiptTextIcon size={15} aria-hidden="true" />
                    <span className="evidence-file-name">{file.name}</span>
                    <span className="evidence-file-size">{formatFileSize(file.size)}</span>
                  </span>
                  <button
                    type="button"
                    className="text-button"
                    disabled={uploading}
                    onClick={() => {
                      setFile(null);
                      setFileType(null);
                      if (fileInputRef.current) fileInputRef.current.value = "";
                    }}
                  >
                    <XIcon size={14} aria-hidden="true" />
                    Remove
                  </button>
                </div>
              ) : null}
            </div>

            <div className="ledger-form-grid">
              <div className="field ledger-form-wide">
                <label className="field-label" htmlFor="upload-label">
                  Merchant or supplier label
                  <span className="field-optional">Optional</span>
                </label>
                <input
                  id="upload-label"
                  className="text-input"
                  type="text"
                  maxLength={160}
                  placeholder="e.g. Stationery Supplier"
                  value={uploadLabel}
                  onChange={(event) => setUploadLabel(event.target.value)}
                  disabled={uploading}
                />
              </div>

              <div className="field">
                <label className="field-label" htmlFor="upload-date">
                  Receipt date
                  <span className="field-optional">Optional</span>
                </label>
                <input
                  id="upload-date"
                  className="text-input"
                  type="date"
                  value={uploadDate}
                  onChange={(event) => setUploadDate(event.target.value)}
                  disabled={uploading}
                />
              </div>

              <div className="field">
                <label className="field-label" htmlFor="upload-total">
                  Total amount
                  <span className="field-optional">Optional</span>
                </label>
                <input
                  id="upload-total"
                  className="text-input"
                  type="text"
                  inputMode="decimal"
                  placeholder="0.00"
                  value={uploadTotal}
                  onChange={(event) => setUploadTotal(event.target.value)}
                  disabled={uploading}
                />
              </div>

              <div className="field">
                <label className="field-label" htmlFor="upload-currency">
                  Currency
                </label>
                <input
                  id="upload-currency"
                  className="text-input"
                  type="text"
                  maxLength={3}
                  value={uploadCurrency}
                  onChange={(event) => setUploadCurrency(event.target.value.toUpperCase())}
                  disabled={uploading}
                />
              </div>
            </div>

            <div className="form-actions">
              <button type="submit" className="button button-forest" disabled={uploading}>
                {uploading ? "Uploading…" : "Upload receipt"}
              </button>
              <button
                type="button"
                className="button button-secondary"
                disabled={uploading}
                onClick={() => {
                  resetUploadForm();
                  setUploadOpen(false);
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        </section>
      ) : null}

      {selectedId ? (
        <section
          ref={detailRef}
          tabIndex={-1}
          className="panel ledger-form-panel"
          aria-labelledby="receipt-detail-title"
        >
          <div className="panel-heading">
            <div>
              <h2 id="receipt-detail-title">Receipt details</h2>
              <p>
                Confirm all four fields to mark the receipt confirmed, or save partial edits as
                needs review.
              </p>
            </div>
            <button
              type="button"
              className="button button-secondary button-sm"
              onClick={closeDetail}
            >
              <XIcon size={15} aria-hidden="true" />
              Close
            </button>
          </div>

          {detailError ? (
            <div className="form-error-banner" role="alert">
              <CircleAlertIcon size={17} aria-hidden="true" />
              <span>{detailError}</span>
            </div>
          ) : null}

          {detailLoading ? (
            <p className="field-hint">Loading receipt…</p>
          ) : detail ? (
            <div className="ledger-form">
              <div className="evidence-action-row">
                <span className="evidence-attached-label">
                  <ReceiptStatusBadge status={detail.receipt.extractionStatus} />
                  <span>
                    Uploaded{" "}
                    <time dateTime={detail.receipt.createdAt}>
                      {formatLocalDateTime(detail.receipt.createdAt)}
                    </time>
                  </span>
                </span>
                {detail.signedViewUrl ? (
                  <button
                    type="button"
                    className="button button-secondary button-sm"
                    onClick={() => handleOpenSignedUrl(detail.signedViewUrl!)}
                  >
                    <ExternalLinkIcon size={14} aria-hidden="true" />
                    View receipt
                  </button>
                ) : (
                  <span className="field-hint">Signed preview unavailable</span>
                )}
              </div>

              {detail.receipt.extractionStatus !== "confirmed" ? (
                <div className="evidence-action-row">
                  <span className="evidence-attached-label">
                    <span>
                      Optional AI prefill suggests fields for review only — it never confirms
                      receipts, verifies payments, or creates transactions.
                    </span>
                  </span>
                  <button
                    type="button"
                    className="button button-secondary button-sm"
                    disabled={extracting || savingDetail}
                    onClick={() => void handleExtractSuggestion()}
                  >
                    {extracting ? "Extracting…" : "Extract details (optional AI)"}
                  </button>
                </div>
              ) : null}

              {extractFeedback ? (
                <div className="form-error-banner" role="alert">
                  <CircleAlertIcon size={17} aria-hidden="true" />
                  <span>{extractFeedback}</span>
                </div>
              ) : null}

              {unconfirmedSuggestion ? (
                <div className="match-note warning" role="status">
                  <TriangleAlertIcon size={16} aria-hidden="true" />
                  <span>
                    <strong>
                      Unconfirmed AI suggestion — verify against the receipt before confirming.
                    </strong>
                    {suggestionNotes ? ` Note: ${suggestionNotes}` : ""}
                  </span>
                </div>
              ) : null}

              <form className="ledger-form" onSubmit={handleConfirmSave} noValidate>
                <div className="ledger-form-grid">
                  <div className="field ledger-form-wide">
                    <label className="field-label" htmlFor="edit-merchant-label">
                      Merchant or supplier label
                    </label>
                    <input
                      id="edit-merchant-label"
                      className="text-input"
                      type="text"
                      maxLength={160}
                      value={editLabel}
                      onChange={(event) => setEditLabel(event.target.value)}
                      disabled={savingDetail}
                    />
                  </div>

                  <div className="field">
                    <label className="field-label" htmlFor="edit-receipt-date">
                      Receipt date
                    </label>
                    <input
                      id="edit-receipt-date"
                      className="text-input"
                      type="date"
                      value={editDate}
                      onChange={(event) => setEditDate(event.target.value)}
                      disabled={savingDetail}
                    />
                  </div>

                  <div className="field">
                    <label className="field-label" htmlFor="edit-total">
                      Total amount
                    </label>
                    <input
                      id="edit-total"
                      className="text-input"
                      type="text"
                      inputMode="decimal"
                      placeholder="0.00"
                      value={editTotal}
                      onChange={(event) => setEditTotal(event.target.value)}
                      disabled={savingDetail}
                    />
                  </div>

                  <div className="field">
                    <label className="field-label" htmlFor="edit-currency">
                      Currency
                    </label>
                    <input
                      id="edit-currency"
                      className="text-input"
                      type="text"
                      maxLength={3}
                      value={editCurrency}
                      onChange={(event) => setEditCurrency(event.target.value.toUpperCase())}
                      disabled={savingDetail}
                    />
                  </div>
                </div>

                <p className="review-disclaimer">
                  <ShieldCheckIcon size={15} aria-hidden="true" />
                  <span>
                    Confirming receipt fields updates this record and writes an audit event. It
                    never marks a customer payment as bank-verified.
                  </span>
                </p>

                <div className="form-actions">
                  <button type="submit" className="button button-forest" disabled={savingDetail}>
                    {savingDetail ? "Saving…" : "Save & confirm fields"}
                  </button>
                </div>
              </form>
            </div>
          ) : null}
        </section>
      ) : null}

      <section className="panel" aria-labelledby="receipts-list-title">
        <div className="panel-heading">
          <div>
            <h2 id="receipts-list-title">Receipt archive</h2>
            <p>
              {result
                ? `${result.total} ${result.total === 1 ? "receipt" : "receipts"}`
                : "Loading receipts…"}
            </p>
          </div>
          <span className="table-meta">Private storage</span>
        </div>

        <div className="filter-chips" role="group" aria-label="Filter receipts by status">
          {FILTER_OPTIONS.map((option) => (
            <button
              key={option.key}
              type="button"
              className="filter-chip"
              aria-pressed={statusFilter === option.key}
              onClick={() => {
                setStatusFilter(option.key);
                setPage(1);
              }}
            >
              {option.label}
            </button>
          ))}
        </div>

        {loading ? (
          <p className="field-hint" style={{ paddingBlock: "1.5rem" }}>
            Loading receipts…
          </p>
        ) : items.length === 0 ? (
          <EmptyState
            icon={InboxIcon}
            tone="neutral"
            title={statusFilter === "all" ? "No receipts yet" : "No matching receipts"}
            description={
              statusFilter === "all"
                ? "Upload a receipt image or PDF to store it privately and confirm its details."
                : "No receipts match the selected extraction status."
            }
            action={
              statusFilter === "all" ? (
                <button
                  type="button"
                  className="button button-primary"
                  onClick={() => setUploadOpen(true)}
                >
                  <PlusIcon size={17} />
                  Upload receipt
                </button>
              ) : (
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => {
                    setStatusFilter("all");
                    setPage(1);
                  }}
                >
                  Clear filter
                </button>
              )
            }
          />
        ) : (
          <>
            <div className="table-wrap" style={{ marginTop: "1rem" }}>
              <table className="data-table responsive-table">
                <caption className="sr-only">Uploaded receipts in your merchant workspace</caption>
                <thead>
                  <tr>
                    <th scope="col">Merchant / label</th>
                    <th scope="col">Receipt date</th>
                    <th scope="col" className="money">
                      Total
                    </th>
                    <th scope="col">Status</th>
                    <th scope="col">Uploaded</th>
                    <th scope="col">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((receipt) => (
                    <tr key={receipt.id}>
                      <td className="cell-primary" data-label="Merchant / label">
                        <strong>{receipt.merchantLabel || "Unlabelled receipt"}</strong>
                      </td>
                      <td data-label="Receipt date">{receipt.receiptDate || "—"}</td>
                      <td className="money" data-label="Total">
                        {receipt.totalMinor !== null && receipt.currency
                          ? formatMoneyMinor(receipt.totalMinor, receipt.currency)
                          : "—"}
                      </td>
                      <td data-label="Status">
                        <ReceiptStatusBadge status={receipt.extractionStatus} />
                      </td>
                      <td data-label="Uploaded">
                        <time dateTime={receipt.createdAt}>
                          {formatLocalDateTime(receipt.createdAt)}
                        </time>
                      </td>
                      <td className="cell-actions" data-label="Action">
                        <button
                          type="button"
                          className="button button-secondary button-sm"
                          onClick={() => void openDetail(receipt.id)}
                        >
                          Inspect / edit
                        </button>
                      </td>
                    </tr>
                  ))}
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
