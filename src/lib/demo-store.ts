"use client";

export type RequestStatus =
  | "created"
  | "submitted"
  | "pending_review"
  | "verified"
  | "manually_confirmed"
  | "rejected"
  | "expired"
  | "cancelled";

export type SubmissionStatus =
  | "submitted"
  | "pending_review"
  | "verified"
  | "manually_confirmed"
  | "rejected";

export type PaymentSubmission = {
  id: string;
  customerName: string;
  provider: string;
  transactionReference: string;
  amountMinor: number;
  status: SubmissionStatus;
  createdAt: string;
  reviewReason?: string;
};

export type PaymentRequest = {
  id: string;
  publicCode: string;
  description: string;
  amountMinor: number;
  currency: "ETB";
  status: RequestStatus;
  createdAt: string;
  expiresAt: string | null;
  submissions: PaymentSubmission[];
};

export type DemoTransaction = {
  id: string;
  paymentRequestId: string;
  description: string;
  amountMinor: number;
  currency: "ETB";
  type: "income";
  source: "manual_review";
  occurredAt: string;
};

export type DemoStore = {
  requests: PaymentRequest[];
  transactions: DemoTransaction[];
};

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
      source: "manual_review",
      occurredAt: hoursAgo(4.5),
    },
  ],
};

export function formatETB(amountMinor: number): string {
  return new Intl.NumberFormat("en-ET", {
    style: "currency",
    currency: "ETB",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amountMinor / 100);
}

export function formatDate(value: string): string {
  return new Intl.DateTimeFormat("en-ET", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

export function makeId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}-${Date.now().toString(36)}`;
}
