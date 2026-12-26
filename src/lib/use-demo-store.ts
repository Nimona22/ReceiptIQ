"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  DEMO_STORAGE_KEY,
  type DemoStore,
  type PaymentRequest,
  createPaymentRequest,
  parseDemoStore,
  reviewPaymentSubmission,
  seedDemoStore,
  submitPaymentReference,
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

type CreateResult = { ok: true; request: PaymentRequest } | { ok: false; message: string };
type ReviewResult = { ok: true } | { ok: false; message: string };

export function useDemoStore() {
  const [store, setStore] = useState<DemoStore>(seedDemoStore);
  const [hydrated, setHydrated] = useState(false);
  const storeRef = useRef<DemoStore>(seedDemoStore);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(DEMO_STORAGE_KEY);
      if (raw) {
        const parsed = parseDemoStore(raw);
        if (parsed) {
          storeRef.current = parsed;
          setStore(parsed);
          window.localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(parsed));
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
      const parsed = parseDemoStore(event.newValue);
      if (parsed) {
        storeRef.current = parsed;
        setStore(parsed);
      }
    };
    window.addEventListener("storage", syncFromAnotherTab);
    return () => window.removeEventListener("storage", syncFromAnotherTab);
  }, []);

  const persist = useCallback((next: DemoStore) => {
    storeRef.current = next;
    setStore(next);
    try {
      window.localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // State still updates for the current session.
    }
  }, []);

  const createRequest = useCallback(
    (input: CreateRequestInput): CreateResult => {
      const result = createPaymentRequest(storeRef.current, input);
      if (!result.ok) return result;
      persist(result.store);
      return { ok: true, request: result.value };
    },
    [persist],
  );

  const submitPayment = useCallback(
    (input: SubmitPaymentInput): ReviewResult => {
      const result = submitPaymentReference(storeRef.current, input);
      if (!result.ok) return result;
      persist(result.store);
      return { ok: true };
    },
    [persist],
  );

  const reviewSubmission = useCallback(
    (
      submissionId: string,
      decision: "manually_confirmed" | "rejected",
      reason?: string,
    ): ReviewResult => {
      const result = reviewPaymentSubmission(storeRef.current, {
        submissionId,
        decision,
        reason,
      });
      if (!result.ok) return result;
      persist(result.store);
      return { ok: true };
    },
    [persist],
  );

  const resetDemo = useCallback(() => {
    persist(seedDemoStore);
  }, [persist]);

  return {
    store,
    hydrated,
    createRequest,
    submitPayment,
    reviewSubmission,
    resetDemo,
  };
}
