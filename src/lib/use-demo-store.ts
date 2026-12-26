"use client";

import { useCallback, useEffect, useState } from "react";
import {
  DEMO_STORAGE_KEY,
  DemoStore,
  PaymentRequest,
  PaymentSubmission,
  formatETB,
  makeId,
  seedDemoStore,
} from "@/lib/demo-store";

type CreateRequestInput = {
  description: string;
  amountBirr: number;
  expiresInHours: number | null;
};

type SubmitPaymentInput = {
  publicCode: string;
  customerName: string;
  provider: string;
  transactionReference: string;
  amountBirr: number;
};

type ReviewResult = { ok: true } | { ok: false; message: string };

export function useDemoStore() {
  const [store, setStore] = useState<DemoStore>(seedDemoStore);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(DEMO_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as DemoStore;
        if (Array.isArray(parsed.requests) && Array.isArray(parsed.transactions)) {
          setStore(parsed);
        } else {
          window.localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(seedDemoStore));
        }
      } else {
        window.localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(seedDemoStore));
      }
    } catch {
      // The demo remains usable in memory if local storage is blocked.
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    const syncFromAnotherTab = (event: StorageEvent) => {
      if (event.key !== DEMO_STORAGE_KEY || !event.newValue) return;
      try {
        const parsed = JSON.parse(event.newValue) as DemoStore;
        if (Array.isArray(parsed.requests) && Array.isArray(parsed.transactions)) {
          setStore(parsed);
        }
      } catch {
        // Ignore malformed cross-tab updates.
      }
    };
    window.addEventListener("storage", syncFromAnotherTab);
    return () => window.removeEventListener("storage", syncFromAnotherTab);
  }, []);

  const commit = useCallback((updater: (current: DemoStore) => DemoStore) => {
    setStore((current) => {
      const next = updater(current);
      try {
        window.localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // State still updates for the current session.
      }
      return next;
    });
  }, []);

  const createRequest = useCallback((input: CreateRequestInput): PaymentRequest => {
    const createdAt = new Date();
    const request: PaymentRequest = {
      id: makeId("request"),
      publicCode: `campus-${Math.random().toString(36).slice(2, 7)}`,
      description: input.description.trim(),
      amountMinor: Math.round(input.amountBirr * 100),
      currency: "ETB",
      status: "created",
      createdAt: createdAt.toISOString(),
      expiresAt: input.expiresInHours
        ? new Date(createdAt.getTime() + input.expiresInHours * 60 * 60 * 1000).toISOString()
        : null,
      submissions: [],
    };
    commit((current) => ({ ...current, requests: [request, ...current.requests] }));
    return request;
  }, [commit]);

  const submitPayment = useCallback((input: SubmitPaymentInput): ReviewResult => {
    const request = store.requests.find((item) => item.publicCode === input.publicCode);
    if (!request) return { ok: false, message: "This payment request could not be found." };
    if (request.status === "manually_confirmed" || request.status === "rejected") {
      return { ok: false, message: "This payment request is already closed." };
    }
    if (request.expiresAt && new Date(request.expiresAt).getTime() < Date.now()) {
      return { ok: false, message: "This payment request has expired." };
    }
    const reference = input.transactionReference.trim().toLowerCase();
    const duplicate = store.requests.some((item) =>
      item.submissions.some((submission) =>
        submission.transactionReference.trim().toLowerCase() === reference,
      ),
    );
    if (duplicate) {
      return { ok: false, message: "That transaction reference has already been submitted." };
    }

    const submission: PaymentSubmission = {
      id: makeId("submission"),
      customerName: input.customerName.trim(),
      provider: input.provider,
      transactionReference: input.transactionReference.trim(),
      amountMinor: Math.round(input.amountBirr * 100),
      status: "pending_review",
      createdAt: new Date().toISOString(),
    };

    commit((current) => ({
      ...current,
      requests: current.requests.map((item) =>
        item.id === request.id
          ? { ...item, status: "pending_review", submissions: [submission, ...item.submissions] }
          : item,
      ),
    }));
    return { ok: true };
  }, [commit, store.requests]);

  const reviewSubmission = useCallback((
    submissionId: string,
    decision: "manually_confirmed" | "rejected",
    reason?: string,
  ): ReviewResult => {
    let result: ReviewResult = { ok: false, message: "Submission not found." };
    commit((current) => {
      const parent = current.requests.find((request) =>
        request.submissions.some((submission) => submission.id === submissionId),
      );
      if (!parent) return current;
      const submission = parent.submissions.find((item) => item.id === submissionId);
      if (!submission) return current;
      if (submission.status !== "pending_review") {
        result = { ok: false, message: "This submission has already been reviewed." };
        return current;
      }
      if (decision === "manually_confirmed" && submission.amountMinor !== parent.amountMinor) {
        result = {
          ok: false,
          message: `Submitted amount does not match the request (${formatETB(parent.amountMinor)}). Review the bank record before confirming.`,
        };
        return current;
      }
      if (decision === "rejected" && !reason?.trim()) {
        result = { ok: false, message: "Add a reason before rejecting this submission." };
        return current;
      }

      const reviewedAt = new Date().toISOString();
      const updatedRequests = current.requests.map((request) => ({
        ...request,
        submissions: request.submissions.map((item) =>
          item.id === submissionId
            ? { ...item, status: decision, reviewReason: reason?.trim() || "Manually checked by merchant." }
            : item,
        ),
      })).map((request) => request.id === parent.id
        ? { ...request, status: decision }
        : request);

      let transactions = current.transactions;
      if (decision === "manually_confirmed") {
        transactions = [
          {
            id: makeId("transaction"),
            paymentRequestId: parent.id,
            description: parent.description,
            amountMinor: submission.amountMinor,
            currency: "ETB",
            type: "income",
            source: "manual_review",
            occurredAt: reviewedAt,
          },
          ...transactions,
        ];
      }
      result = { ok: true };
      return { requests: updatedRequests, transactions };
    });
    return result;
  }, [commit]);

  const resetDemo = useCallback(() => {
    try {
      window.localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(seedDemoStore));
    } catch {
      // The in-memory state can still be reset.
    }
    setStore(seedDemoStore);
  }, []);

  return {
    store,
    hydrated,
    createRequest,
    submitPayment,
    reviewSubmission,
    resetDemo,
  };
}
