import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  computePayloadHash,
  computeWebhookSignature,
  isSupportedWebhookProvider,
  processProviderWebhook,
  providerWebhookPayloadSchema,
  verifyWebhookSignature,
  type WebhookRpcClient,
} from "../src/lib/payments/webhook";

const SECRET = "whsec_sandbox_test_secret_value_123456";
const SUBMISSION_ID = "44444444-4444-4444-8444-444444444444";
const TX_ID = "55555555-5555-4555-8555-555555555555";
const EVENT_ROW_ID = "66666666-6666-4666-8666-666666666666";

function createFakeWebhookClient(
  handler: (
    fnName: string,
    args: unknown,
  ) => {
    data: unknown;
    error: { code?: string; message?: string } | null;
  },
) {
  const calls: Array<{ fnName: string; args: unknown }> = [];
  const client: WebhookRpcClient = {
    async rpc(fnName: string, args: unknown) {
      calls.push({ fnName, args });
      return handler(fnName, args);
    },
  } as unknown as WebhookRpcClient;
  return { client, calls };
}

describe("sandbox provider webhook verification", () => {
  it("verifies HMAC-SHA256 signatures in constant time and rejects invalid/missing/tampered values", () => {
    const rawBody = JSON.stringify({ eventId: "evt_1", amountMinor: 12500 });
    const sig = computeWebhookSignature(rawBody, SECRET);

    assert.equal(verifyWebhookSignature(rawBody, sig, SECRET), true);
    assert.equal(verifyWebhookSignature(rawBody, `sha256=${sig}`, SECRET), true);
    assert.equal(verifyWebhookSignature(rawBody, sig.toUpperCase(), SECRET), true);

    assert.equal(verifyWebhookSignature(rawBody, null, SECRET), false);
    assert.equal(verifyWebhookSignature(rawBody, "", SECRET), false);
    assert.equal(verifyWebhookSignature(rawBody, sig, null), false);
    assert.equal(verifyWebhookSignature(rawBody, sig, "wrong-secret"), false);
    assert.equal(verifyWebhookSignature(`${rawBody} `, sig, SECRET), false);
    assert.equal(verifyWebhookSignature(rawBody, "not-hex", SECRET), false);
    assert.equal(verifyWebhookSignature(rawBody, "a".repeat(62), SECRET), false);
  });

  it("restricts supported providers strictly to sandbox", () => {
    assert.equal(isSupportedWebhookProvider("sandbox"), true);
    assert.equal(isSupportedWebhookProvider("SANDBOX"), true);
    assert.equal(isSupportedWebhookProvider("telebirr"), false);
    assert.equal(isSupportedWebhookProvider("cbe"), false);
    assert.equal(isSupportedWebhookProvider(""), false);
  });

  it("validates webhook payload schema strictly", () => {
    const ok = providerWebhookPayloadSchema.safeParse({
      eventId: "  evt_sandbox_001  ",
      submissionId: SUBMISSION_ID,
      amountMinor: 12500,
      currency: "etb",
      settlementState: "settled",
      providerReference: "SBX-001",
    });
    assert.equal(ok.success, true);
    if (ok.success) {
      assert.equal(ok.data.eventId, "evt_sandbox_001");
      assert.equal(ok.data.currency, "ETB");
    }

    assert.equal(
      providerWebhookPayloadSchema.safeParse({
        eventId: "evt_1",
        submissionId: SUBMISSION_ID,
        amountMinor: 12.5,
        currency: "ETB",
        settlementState: "settled",
      }).success,
      false,
    );
    assert.equal(
      providerWebhookPayloadSchema.safeParse({
        eventId: "evt_1",
        submissionId: SUBMISSION_ID,
        amountMinor: 12500,
        currency: "ETB",
        settlementState: "verified",
      }).success,
      false,
    );
    assert.equal(
      providerWebhookPayloadSchema.safeParse({
        eventId: "evt_1",
        submissionId: SUBMISSION_ID,
        amountMinor: 12500,
        currency: "ETB",
        settlementState: "settled",
        extra: true,
      }).success,
      false,
    );
  });

  it("processes valid signed sandbox webhooks, forwards payload hash, and handles error states safely", async () => {
    const payload = JSON.stringify({
      eventId: "evt_sandbox_100",
      submissionId: SUBMISSION_ID,
      amountMinor: 25000,
      currency: "ETB",
      settlementState: "settled",
      providerReference: "SBX-100",
    });
    const sig = computeWebhookSignature(payload, SECRET);
    const expectedHash = computePayloadHash(payload);

    // Unsupported provider -> 404
    const { client, calls } = createFakeWebhookClient(() => ({
      data: [
        {
          submission_id: SUBMISSION_ID,
          status: "verified",
          request_status: "verified",
          transaction_id: TX_ID,
          event_id: EVENT_ROW_ID,
          idempotent_replay: false,
          message: "Submission verified by payment provider webhook.",
        },
      ],
      error: null,
    }));

    const badProvider = await processProviderWebhook(client, {
      provider: "telebirr",
      rawBody: payload,
      signatureHeader: sig,
      secret: SECRET,
    });
    assert.equal(badProvider.ok, false);
    if (!badProvider.ok) assert.equal(badProvider.error.status, 404);

    // Missing secret -> 503
    const noSecret = await processProviderWebhook(client, {
      provider: "sandbox",
      rawBody: payload,
      signatureHeader: sig,
      secret: null,
    });
    assert.equal(noSecret.ok, false);
    if (!noSecret.ok) assert.equal(noSecret.error.status, 503);

    // Invalid signature -> 401
    const badSig = await processProviderWebhook(client, {
      provider: "sandbox",
      rawBody: payload,
      signatureHeader: "0".repeat(64),
      secret: SECRET,
    });
    assert.equal(badSig.ok, false);
    if (!badSig.ok) assert.equal(badSig.error.status, 401);
    assert.equal(calls.length, 0);

    // Valid signed payload -> 200
    const ok = await processProviderWebhook(client, {
      provider: "sandbox",
      rawBody: payload,
      signatureHeader: `sha256=${sig}`,
      secret: SECRET,
    });
    assert.equal(ok.ok, true);
    if (ok.ok) {
      assert.equal(ok.data.provider, "sandbox");
      assert.equal(ok.data.sandbox, true);
      assert.equal(ok.data.status, "verified");
      assert.equal(ok.data.transactionId, TX_ID);
      assert.equal(ok.data.idempotentReplay, false);
    }
    assert.equal(calls[0]?.fnName, "verify_payment_submission_from_provider");
    assert.equal((calls[0]?.args as Record<string, unknown>).p_payload_hash, expectedHash);

    // Mismatch error 22023 -> 422
    const mismatchClient = createFakeWebhookClient(() => ({
      data: null,
      error: { code: "22023", message: "provider amount does not match the payment request" },
    }));
    const mismatch = await processProviderWebhook(mismatchClient.client, {
      provider: "sandbox",
      rawBody: payload,
      signatureHeader: sig,
      secret: SECRET,
    });
    assert.equal(mismatch.ok, false);
    if (!mismatch.ok) assert.equal(mismatch.error.status, 422);

    // Replay conflict 55000 -> 409
    const conflictClient = createFakeWebhookClient(() => ({
      data: null,
      error: {
        code: "55000",
        message: "webhook event id was already processed with a different payload",
      },
    }));
    const conflict = await processProviderWebhook(conflictClient.client, {
      provider: "sandbox",
      rawBody: payload,
      signatureHeader: sig,
      secret: SECRET,
    });
    assert.equal(conflict.ok, false);
    if (!conflict.ok) assert.equal(conflict.error.status, 409);
  });
});
