"use client";

import {
  type DemoStore,
  formatETBMinor,
  makeId,
} from "@/lib/demo-domain";

export {
  type DemoStore,
  type DemoTransaction,
  type PaymentRequest,
  type PaymentSubmission,
  type RequestStatus,
  type SubmissionStatus,
  type TransactionSource,
  MAX_AMOUNT_BIRR,
  birrToMinor,
  calculateRecordedIncomeMinor,
  countAwaitingReview,
  countOpenRequests,
  createPaymentRequest,
  getEffectiveRequestStatus,
  hasActiveSubmission,
  isRequestClosed,
  isRequestExpired,
  makeId,
  parseDemoStore,
  reviewPaymentSubmission,
  submitPaymentReference,
} from "@/lib/demo-domain";

export const DEMO_STORAGE_KEY = "receiptiq-demo-v1";

const now = Date.now();
const hoursAgo = (hours: number) => new Date(now - hours * 60 * 60 * 1000).toISOString();

export const seedDemoStore: DemoStore = {
  requests: [
    {
      id: "demo-request-1",
      publicCode: "campus-7k2p9",
      description: "Lunch order · Table 04",
      amountMinor: 18500,
      currency: "ETB",
      status: "pending_review",
      createdAt: hoursAgo(1),
      expiresAt: new Date(now + 6 * 60 * 60 * 1000).toISOString(),
      submissions: [
        {
          id: "demo-submission-1",
          customerName: "Mekdes T.",
          provider: "Telebirr",
          transactionReference: "TB-2026-784291",
          amountMinor: 18500,
          status: "pending_review",
          createdAt: hoursAgo(0.5),
        },
      ],
    },
    {
      id: "demo-request-2",
      publicCode: "campus-4m8q1",
      description: "Notebook and stationery",
      amountMinor: 32000,
      currency: "ETB",
      status: "manually_confirmed",
      createdAt: hoursAgo(5),
      expiresAt: null,
      submissions: [
        {
          id: "demo-submission-2",
          customerName: "Samuel K.",
          provider: "CBE Birr",
          transactionReference: "CBE-DEMO-192083",
          amountMinor: 32000,
          status: "manually_confirmed",
          createdAt: hoursAgo(4.5),
          reviewedAt: hoursAgo(4.4),
          reviewReason: "Manually checked against the merchant's bank app.",
        },
      ],
    },
    {
      id: "demo-request-3",
      publicCode: "campus-9n3x5",
      description: "Coffee and pastry",
      amountMinor: 9500,
      currency: "ETB",
      status: "created",
      createdAt: hoursAgo(0.2),
      expiresAt: new Date(now + 3 * 60 * 60 * 1000).toISOString(),
      submissions: [],
    },
  ],
  transactions: [
    {
      id: "demo-transaction-1",
      paymentRequestId: "demo-request-2",
      description: "Notebook and stationery",
      amountMinor: 32000,
      currency: "ETB",
      type: "income",
      source: "manual",
      occurredAt: hoursAgo(4.5),
    },
  ],
};

export const formatETB = formatETBMinor;

export function formatDate(value: string): string {
  return new Intl.DateTimeFormat("en-ET", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

export { makeId as createId };
