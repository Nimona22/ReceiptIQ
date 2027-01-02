"use client";

// Mounted only in a throwaway checkout by app-interactions.browser.mjs.
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { PasswordInput } from "@/components/ui/password-input";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FilterGroup } from "@/components/ui/filter-group";
import { ExpandableSearch } from "@/components/ui/expandable-search";
import { SkeletonHandoff } from "@/components/ui/skeleton-handoff";
import { ProgressButton } from "@/components/ui/progress-button";
import { LiveRequestsView } from "@/components/merchant/live-requests-view";
import { LiveReviewView } from "@/components/merchant/live-review-view";
import { LiveDashboardView } from "@/components/merchant/live-dashboard-view";
import { LiveTransactionsView } from "@/components/merchant/live-transactions-view";
import { LiveNewRequestView } from "@/components/merchant/live-new-request-view";
import { LiveReceiptsView } from "@/components/merchant/live-receipts-view";
import { LiveReportsView } from "@/components/merchant/live-reports-view";
import { LivePaymentView } from "@/components/pay/live-payment-view";
import type { LiveMerchantContext } from "@/lib/payments/server-page";

const context: LiveMerchantContext = {
  mode: "live",
  merchant: {
    id: "11111111-1111-4111-8111-111111111111",
    displayName: "Fictional Campus Shop",
    businessType: "Test fixture",
  },
  user: { displayName: "Test Merchant", email: "merchant@example.test" },
};

function Controls() {
  const [value, setValue] = useState("all");
  const [query, setQuery] = useState("");
  const [count, setCount] = useState(1);
  const [open, setOpen] = useState(false);
  const [normal, setNormal] = useState(false);
  const [confirmations, setConfirmations] = useState(0);
  const [loading, setLoading] = useState(true);
  const [result, setResult] = useState("content");
  const [pending, setPending] = useState(false);
  return (
    <main style={{ padding: 32, maxWidth: 900, display: "grid", gap: 24 }}>
      <h1>Interaction checks</h1>
      <label htmlFor="test-password">Password</label>
      <PasswordInput id="test-password" name="password" autoComplete="off" />
      <FilterGroup
        label="Unequal filters"
        value={value}
        onChange={setValue}
        options={[
          { key: "all", label: "All", count },
          { key: "pending", label: "Pending review" },
          { key: "manual", label: "Manually confirmed" },
          { key: "closed", label: "Closed" },
        ]}
      />
      <button type="button" onClick={() => setCount(100000)}>
        Change count
      </button>
      <div className="requests-toolbar">
        <ExpandableSearch
          id="test-search"
          label="Search fixture"
          placeholder="Search records…"
          value={query}
          onChange={setQuery}
          onClear={() => setQuery("")}
        />
        <button type="button">Outside search</button>
      </div>
      <button
        type="button"
        onClick={() => {
          setNormal(false);
          setOpen(true);
        }}
      >
        Open hold dialog
      </button>
      <button
        type="button"
        onClick={() => {
          setNormal(true);
          setOpen(true);
        }}
      >
        Open normal dialog
      </button>
      <output aria-label="Confirmations">{confirmations}</output>
      <ConfirmDialog
        open={open}
        title="Reset fictional fixture?"
        description="This only increments a counter."
        confirmLabel="Reset demo data"
        holdToConfirm={!normal}
        tone="danger"
        onConfirm={() => {
          setConfirmations((n) => n + 1);
          setOpen(false);
        }}
        onCancel={() => setOpen(false)}
      />
      <div>
        <button type="button" onClick={() => setLoading(true)}>
          Load
        </button>
        {["content", "empty", "error"].map((state) => (
          <button
            key={state}
            type="button"
            onClick={() => {
              setResult(state);
              setLoading(false);
            }}
          >
            Resolve {state}
          </button>
        ))}
      </div>
      <SkeletonHandoff
        loading={loading}
        skeleton={
          <div className="list-skeleton">
            <span className="skeleton skeleton-row" />
          </div>
        }
      >
        {result === "content" ? (
          <button type="button">Use loaded record</button>
        ) : (
          <p role={result === "error" ? "alert" : undefined}>
            {result === "error" ? "Load failed. Retry available." : "No records"}
          </p>
        )}
      </SkeletonHandoff>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setPending(true);
        }}
      >
        <label htmlFor="required-value">Required value</label>
        <input id="required-value" required />
        <ProgressButton
          type="submit"
          className="button button-primary"
          pending={pending}
          pendingLabel="Submitting…"
        >
          Save fixture
        </ProgressButton>
      </form>
      <button type="button" onClick={() => setPending(false)}>
        Fail pending action
      </button>
    </main>
  );
}

function Fixture() {
  useEffect(() => {
    document.documentElement.dataset.interactionReady = "true";
    return () => {
      delete document.documentElement.dataset.interactionReady;
    };
  }, []);
  const view = useSearchParams().get("view");
  switch (view) {
    case "requests":
      return <LiveRequestsView context={context} />;
    case "review":
      return <LiveReviewView context={context} />;
    case "dashboard":
      return <LiveDashboardView context={context} />;
    case "transactions":
      return <LiveTransactionsView context={context} />;
    case "new-request":
      return <LiveNewRequestView context={context} />;
    case "receipts":
      return <LiveReceiptsView context={context} />;
    case "reports":
      return <LiveReportsView context={context} />;
    case "pay":
      return <LivePaymentView code="FICTIONAL-TEST" />;
    default:
      return <Controls />;
  }
}
export default function InteractionFixture() {
  return (
    <Suspense>
      <Fixture />
    </Suspense>
  );
}
