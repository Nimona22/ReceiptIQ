import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type DemoStore,
  birrToMinor,
  calculateRecordedIncomeMinor,
  countAwaitingReview,
  countOpenRequests,
  createPaymentRequest,
  getEffectiveRequestStatus,
  parseDemoStore,
  reviewPaymentSubmission,
  submitPaymentReference,
} from "../src/lib/demo-domain";

const BASE_NOW = Date.parse("2026-12-26T12:00:00.000Z");

function emptyStore(): DemoStore {
  return { requests: [], transactions: [] };
}

function makeOpenRequest(amountBirr = 185, expiresInHours: number | null = 24) {
  const created = createPaymentRequest(
    emptyStore(),
    {
      description: "Campus lunch order",
      amountBirr,
      expiresInHours,
    },
    BASE_NOW,
  );
  assert.equal(created.ok, true);
  return { store: created.store, request: created.value };
}

describe("ReceiptIQ demo domain logic", () => {
  it("1. rejects duplicate transaction references (case-insensitive and trimmed)", () => {
    const first = makeOpenRequest(100);
    const second = createPaymentRequest(
      first.store,
      { description: "Coffee", amountBirr: 50, expiresInHours: 12 },
      BASE_NOW,
    );
    assert.equal(second.ok, true);

    const sub1 = submitPaymentReference(
      second.store,
      {
        publicCode: first.request.publicCode,
        customerName: "Mekdes T.",
        provider: "Telebirr",
        transactionReference: "TB-DUP-001",
        amountBirr: 100,
      },
      BASE_NOW + 1000,
    );
    assert.equal(sub1.ok, true);

    const sub2 = submitPaymentReference(
      sub1.store,
      {
        publicCode: second.value.publicCode,
        customerName: "Samuel K.",
        provider: "CBE Birr",
        transactionReference: "  tb-dup-001  ",
        amountBirr: 50,
      },
      BASE_NOW + 2000,
    );
    assert.equal(sub2.ok, false);
    assert.match(sub2.message, /already been submitted/i);
  });

  it("2. prevents multiple active submissions against the same payment request", () => {
    const { store, request } = makeOpenRequest(185);
    const first = submitPaymentReference(
      store,
      {
        publicCode: request.publicCode,
        customerName: "Customer A",
        provider: "Telebirr",
        transactionReference: "REF-ACTIVE-1",
        amountBirr: 185,
      },
      BASE_NOW + 1000,
    );
    assert.equal(first.ok, true);

    const second = submitPaymentReference(
      first.store,
      {
        publicCode: request.publicCode,
        customerName: "Customer B",
        provider: "Telebirr",
        transactionReference: "REF-ACTIVE-2",
        amountBirr: 185,
      },
      BASE_NOW + 2000,
    );
    assert.equal(second.ok, false);
    assert.match(second.message, /already has a submission awaiting review/i);
    assert.equal(first.store.requests[0]?.submissions.length, 1);
  });

  it("3. prevents double confirmation and ensures at most one income transaction per request", () => {
    const { store, request } = makeOpenRequest(185);
    const submitted = submitPaymentReference(
      store,
      {
        publicCode: request.publicCode,
        customerName: "Customer A",
        provider: "Telebirr",
        transactionReference: "REF-CONF-1",
        amountBirr: 185,
      },
      BASE_NOW + 1000,
    );
    assert.equal(submitted.ok, true);

    const confirmed = reviewPaymentSubmission(
      submitted.store,
      { submissionId: submitted.value.id, decision: "manually_confirmed" },
      BASE_NOW + 2000,
    );
    assert.equal(confirmed.ok, true);
    assert.equal(confirmed.store.transactions.length, 1);
    assert.equal(confirmed.store.transactions[0]?.source, "manual");
    assert.equal(confirmed.store.requests[0]?.status, "manually_confirmed");

    // Re-confirming the same submission fails
    const reconfirm = reviewPaymentSubmission(
      confirmed.store,
      { submissionId: submitted.value.id, decision: "manually_confirmed" },
      BASE_NOW + 3000,
    );
    assert.equal(reconfirm.ok, false);

    // Legacy corrupted store with two pending submissions on one request:
    // confirming one must reject the other and record only one income transaction.
    const legacyStore: DemoStore = {
      requests: [
        {
          ...request,
          status: "pending_review",
          submissions: [
            {
              id: "legacy-sub-1",
              customerName: "First",
              provider: "Telebirr",
              transactionReference: "LEG-1",
              amountMinor: 18500,
              status: "pending_review",
              createdAt: new Date(BASE_NOW).toISOString(),
            },
            {
              id: "legacy-sub-2",
              customerName: "Second",
              provider: "Telebirr",
              transactionReference: "LEG-2",
              amountMinor: 18500,
              status: "pending_review",
              createdAt: new Date(BASE_NOW).toISOString(),
            },
          ],
        },
      ],
      transactions: [],
    };

    const legacyConfirm1 = reviewPaymentSubmission(
      legacyStore,
      { submissionId: "legacy-sub-1", decision: "manually_confirmed" },
      BASE_NOW + 5000,
    );
    assert.equal(legacyConfirm1.ok, true);
    assert.equal(legacyConfirm1.store.transactions.length, 1);
    assert.equal(countAwaitingReview(legacyConfirm1.store), 0);

    const legacyConfirm2 = reviewPaymentSubmission(
      legacyConfirm1.store,
      { submissionId: "legacy-sub-2", decision: "manually_confirmed" },
      BASE_NOW + 6000,
    );
    assert.equal(legacyConfirm2.ok, false);
    assert.equal(legacyConfirm1.store.transactions.length, 1);
  });

  it("4. calculates recorded income accurately in integer minor units without double counting", () => {
    const req1 = makeOpenRequest(125.75);
    const req2 = createPaymentRequest(
      req1.store,
      { description: "Notebook", amountBirr: 320.25, expiresInHours: null },
      BASE_NOW,
    );
    assert.equal(req2.ok, true);

    const sub1 = submitPaymentReference(
      req2.store,
      {
        publicCode: req1.request.publicCode,
        customerName: "A",
        provider: "Telebirr",
        transactionReference: "INC-1",
        amountBirr: 125.75,
      },
      BASE_NOW + 1000,
    );
    assert.equal(sub1.ok, true);

    const conf1 = reviewPaymentSubmission(
      sub1.store,
      { submissionId: sub1.value.id, decision: "manually_confirmed" },
      BASE_NOW + 2000,
    );
    assert.equal(conf1.ok, true);

    const sub2 = submitPaymentReference(
      conf1.store,
      {
        publicCode: req2.value.publicCode,
        customerName: "B",
        provider: "CBE Birr",
        transactionReference: "INC-2",
        amountBirr: 320.25,
      },
      BASE_NOW + 3000,
    );
    assert.equal(sub2.ok, true);

    const conf2 = reviewPaymentSubmission(
      sub2.store,
      { submissionId: sub2.value.id, decision: "manually_confirmed" },
      BASE_NOW + 4000,
    );
    assert.equal(conf2.ok, true);

    assert.equal(calculateRecordedIncomeMinor(conf2.store), 44600);

    // Even if duplicate transaction rows existed in corrupted data, income stays deduplicated.
    const dupTxStore: DemoStore = {
      ...conf2.store,
      transactions: [conf2.store.transactions[0]!, ...conf2.store.transactions],
    };
    assert.equal(calculateRecordedIncomeMinor(dupTxStore), 44600);
  });

  it("5. prevents confirming submissions with mismatched amounts", () => {
    const { store, request } = makeOpenRequest(95);
    const submitted = submitPaymentReference(
      store,
      {
        publicCode: request.publicCode,
        customerName: "Mismatch User",
        provider: "CBE Birr",
        transactionReference: "REF-MISMATCH-1",
        amountBirr: 80,
      },
      BASE_NOW + 1000,
    );
    assert.equal(submitted.ok, true);

    const confirmAttempt = reviewPaymentSubmission(
      submitted.store,
      { submissionId: submitted.value.id, decision: "manually_confirmed" },
      BASE_NOW + 2000,
    );
    assert.equal(confirmAttempt.ok, false);
    assert.match(confirmAttempt.message, /does not match/i);
    assert.equal(submitted.store.transactions.length, 0);
  });

  it("6. marks expired requests as expired, excludes them from open count, and blocks submission", () => {
    const { store, request } = makeOpenRequest(50, 1);
    const afterExpiry = BASE_NOW + 60 * 60 * 1000 + 1000;

    assert.equal(getEffectiveRequestStatus(request, BASE_NOW), "created");
    assert.equal(countOpenRequests(store, BASE_NOW), 1);

    assert.equal(getEffectiveRequestStatus(request, afterExpiry), "expired");
    assert.equal(countOpenRequests(store, afterExpiry), 0);

    const attempt = submitPaymentReference(
      store,
      {
        publicCode: request.publicCode,
        customerName: "Late Customer",
        provider: "Telebirr",
        transactionReference: "REF-LATE-1",
        amountBirr: 50,
      },
      afterExpiry,
    );
    assert.equal(attempt.ok, false);
    assert.match(attempt.message, /expired/i);
  });

  it("7. blocks submissions to confirmed, verified, rejected, and cancelled requests", () => {
    const closedStatuses = ["manually_confirmed", "verified", "rejected", "cancelled"] as const;
    for (const status of closedStatuses) {
      const { store, request } = makeOpenRequest(100);
      const closedStore: DemoStore = {
        ...store,
        requests: [{ ...request, status }],
      };
      const attempt = submitPaymentReference(
        closedStore,
        {
          publicCode: request.publicCode,
          customerName: "Customer",
          provider: "Telebirr",
          transactionReference: `REF-${status}`,
          amountBirr: 100,
        },
        BASE_NOW + 1000,
      );
      assert.equal(attempt.ok, false, `Expected ${status} request to reject submission`);
      assert.match(attempt.message, /closed/i);
    }
  });

  it("8. rejects invalid input and invalid localStorage payloads via Zod", () => {
    assert.equal(birrToMinor(0).ok, false);
    assert.equal(birrToMinor(-10).ok, false);
    assert.equal(birrToMinor(Number.NaN).ok, false);
    assert.equal(birrToMinor(Number.POSITIVE_INFINITY).ok, false);
    assert.equal(birrToMinor(10.123).ok, false);
    assert.equal(birrToMinor(10_000_001).ok, false);
    assert.deepEqual(birrToMinor(19.99), { ok: true, minor: 1999 });

    const badCreate = createPaymentRequest(emptyStore(), {
      description: "   ",
      amountBirr: 100,
      expiresInHours: 24,
    });
    assert.equal(badCreate.ok, false);

    assert.equal(parseDemoStore("{not json"), null);
    assert.equal(parseDemoStore(JSON.stringify({ requests: "bad", transactions: [] })), null);
    assert.equal(
      parseDemoStore(JSON.stringify({ requests: [{ id: "incomplete" }], transactions: [] })),
      null,
    );

    // Legacy "manual_review" source is normalized to "manual"
    const legacyJson = JSON.stringify({
      requests: [],
      transactions: [
        {
          id: "tx-legacy",
          paymentRequestId: "req-1",
          description: "Legacy sale",
          amountMinor: 1000,
          currency: "ETB",
          type: "income",
          source: "manual_review",
          occurredAt: new Date(BASE_NOW).toISOString(),
        },
      ],
    });
    const parsedLegacy = parseDemoStore(legacyJson);
    assert.ok(parsedLegacy);
    assert.equal(parsedLegacy.transactions[0]?.source, "manual");
  });

  it("9. handles rejection reason validation and blocks resubmission to rejected requests", () => {
    const { store, request } = makeOpenRequest(150);
    const submitted = submitPaymentReference(
      store,
      {
        publicCode: request.publicCode,
        customerName: "Reject Test",
        provider: "Telebirr",
        transactionReference: "REF-REJ-1",
        amountBirr: 150,
      },
      BASE_NOW + 1000,
    );
    assert.equal(submitted.ok, true);

    const noReason = reviewPaymentSubmission(
      submitted.store,
      { submissionId: submitted.value.id, decision: "rejected", reason: "   " },
      BASE_NOW + 2000,
    );
    assert.equal(noReason.ok, false);
    assert.match(noReason.message, /reason/i);

    const rejected = reviewPaymentSubmission(
      submitted.store,
      {
        submissionId: submitted.value.id,
        decision: "rejected",
        reason: "No matching credit received",
      },
      BASE_NOW + 3000,
    );
    assert.equal(rejected.ok, true);
    assert.equal(rejected.store.requests[0]?.status, "rejected");
    assert.equal(rejected.value.reviewReason, "No matching credit received");
    assert.ok(rejected.value.reviewedAt);
    assert.equal(rejected.store.transactions.length, 0);

    const resubmission = submitPaymentReference(
      rejected.store,
      {
        publicCode: request.publicCode,
        customerName: "Reject Test",
        provider: "Telebirr",
        transactionReference: "REF-REJ-2",
        amountBirr: 150,
      },
      BASE_NOW + 4000,
    );
    assert.equal(resubmission.ok, false);
    assert.match(resubmission.message, /closed/i);
  });
});
