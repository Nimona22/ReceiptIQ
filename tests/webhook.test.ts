import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { POST } from "../src/app/api/webhooks/[provider]/route";
import {
  computeWebhookSignature,
  isSupportedWebhookProvider,
  processProviderWebhook,
  providerWebhookPayloadSchema,
  verifyWebhookSignature,
  WEBHOOK_SIGNATURE_HEADER,
  type WebhookSimulationResponseDTO,
} from "../src/lib/payments/webhook";

const SECRET = "whsec_sandbox_test_secret_value_123456";
const SUBMISSION_ID = "44444444-4444-4444-8444-444444444444";
const PAYLOAD = {
  eventId: "evt_sandbox_100",
  submissionId: SUBMISSION_ID,
  amountMinor: 25000,
  currency: "ETB",
  settlementState: "settled",
  providerReference: "SBX-100",
};
const RAW_BODY = JSON.stringify(PAYLOAD);
type WebhookErrorResponse = { error: { code: string; message: string } };

function signedParams(rawBody = RAW_BODY) {
  return {
    provider: "sandbox",
    rawBody,
    signatureHeader: computeWebhookSignature(rawBody, SECRET),
    secret: SECRET,
  };
}

function webhookRequest(
  rawBody = RAW_BODY,
  signature: string | null = computeWebhookSignature(rawBody, SECRET),
) {
  return new Request("http://localhost/api/webhooks/sandbox", {
    method: "POST",
    headers: signature === null ? {} : { [WEBHOOK_SIGNATURE_HEADER]: signature },
    body: rawBody,
  });
}

describe("sandbox webhook simulation", () => {
  it("uses HMAC-SHA256 and rejects invalid, missing, or tampered signatures", () => {
    assert.equal(
      computeWebhookSignature("Hi There", String.fromCharCode(11).repeat(20)),
      "b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7",
    );
    const sig = computeWebhookSignature(RAW_BODY, SECRET);
    for (const signature of [sig, "sha256=" + sig, sig.toUpperCase()]) {
      assert.equal(verifyWebhookSignature(RAW_BODY, signature, SECRET), true);
    }
    for (const signature of [null, "", "not-hex", "a".repeat(62), "0".repeat(64)]) {
      assert.equal(verifyWebhookSignature(RAW_BODY, signature, SECRET), false);
    }
    assert.equal(verifyWebhookSignature(RAW_BODY, sig, null), false);
    assert.equal(verifyWebhookSignature(RAW_BODY, sig, "wrong-secret"), false);
    assert.equal(verifyWebhookSignature(RAW_BODY + " ", sig, SECRET), false);
  });

  it("restricts supported providers to sandbox and normalizes its name", async () => {
    assert.equal(isSupportedWebhookProvider("sandbox"), true);
    assert.equal(isSupportedWebhookProvider(" SANDBOX "), true);
    for (const provider of ["telebirr", "cbe", "", "sandbox-live"]) {
      const result = await processProviderWebhook({ ...signedParams(), provider });
      assert.equal(result.ok, false);
      if (!result.ok) assert.equal(result.error.status, 404);
    }
    const result = await processProviderWebhook({ ...signedParams(), provider: " SANDBOX " });
    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.data.provider, "sandbox");
  });

  it("normalizes valid payload fields and strictly rejects invalid amounts, states, and extra fields", () => {
    const valid = providerWebhookPayloadSchema.safeParse({
      ...PAYLOAD,
      eventId: "  evt_sandbox_100  ",
      currency: "etb",
    });
    assert.equal(valid.success, true);
    if (valid.success) {
      assert.equal(valid.data.eventId, "evt_sandbox_100");
      assert.equal(valid.data.currency, "ETB");
    }
    for (const invalid of [
      { ...PAYLOAD, amountMinor: 12.5 },
      { ...PAYLOAD, amountMinor: 0 },
      { ...PAYLOAD, amountMinor: Number.MAX_SAFE_INTEGER + 1 },
      { ...PAYLOAD, settlementState: "verified" },
      { ...PAYLOAD, submissionId: "not-a-uuid" },
      { ...PAYLOAD, extra: true },
    ]) {
      assert.equal(providerWebhookPayloadSchema.safeParse(invalid).success, false);
    }
  });

  it("returns an explicitly labelled simulation without claiming payment verification or persisted IDs", async () => {
    const result = await processProviderWebhook(signedParams());
    assert.equal(result.ok, true);
    if (!result.ok) return;
    const { message, ...data } = result.data;
    assert.deepEqual(data, {
      provider: "sandbox",
      sandbox: true,
      simulationOnly: true,
      recordsChanged: false,
      status: "simulated",
      submissionId: SUBMISSION_ID,
      eventId: "evt_sandbox_100",
    });
    assert.match(message, /sandbox simulation only/i);
    assert.match(message, /no payment or financial records were changed/i);
    assert.match(message, /does not confirm provider settlement/i);
    assert.equal("transactionId" in data, false);
    assert.equal("requestStatus" in data, false);
    assert.equal("idempotentReplay" in data, false);
  });

  it("keeps all settlement states and repeated deliveries simulation-only", async () => {
    for (const settlementState of ["pending", "settled", "failed", "reversed"]) {
      const params = signedParams(JSON.stringify({ ...PAYLOAD, settlementState }));
      const first = await processProviderWebhook(params);
      const replay = await processProviderWebhook(params);
      assert.deepEqual(first, replay);
      assert.equal(first.ok, true);
      if (first.ok) {
        assert.equal(first.data.status, "simulated");
        assert.equal(first.data.recordsChanged, false);
      }
    }
  });

  it("rejects missing configuration and invalid signatures before parsing the body", async () => {
    for (const [params, status] of [
      [{ ...signedParams(), secret: null }, 503],
      [{ ...signedParams(), signatureHeader: null }, 401],
      [{ ...signedParams(), signatureHeader: "0".repeat(64) }, 401],
      [{ ...signedParams(), rawBody: "invalid JSON" }, 401],
    ] as const) {
      const result = await processProviderWebhook(params);
      assert.equal(result.ok, false);
      if (!result.ok) assert.equal(result.error.status, status);
    }
  });

  it("rejects correctly signed malformed JSON and invalid payloads", async () => {
    for (const [body, status] of [
      ["{", 400],
      ["null", 422],
      ["[]", 422],
      ["{}", 422],
      [JSON.stringify({ ...PAYLOAD, amountMinor: -1 }), 422],
      [JSON.stringify({ ...PAYLOAD, settlementState: "verified" }), 422],
      [JSON.stringify({ ...PAYLOAD, status: "verified", sandbox: false }), 422],
    ] as const) {
      const result = await processProviderWebhook(signedParams(body));
      assert.equal(result.ok, false);
      if (!result.ok) assert.equal(result.error.status, status);
    }
  });
});

describe("sandbox webhook endpoint", () => {
  it("simulates a signed event without Supabase credentials or any network access", async (t) => {
    const saved = process.env;
    t.after(() => {
      process.env = saved;
    });
    process.env = { NODE_ENV: "test", PAYMENT_PROVIDER_WEBHOOK_SECRET: SECRET };
    const network = t.mock.method(globalThis, "fetch", async () => {
      throw new Error("Sandbox simulation must never access the network.");
    });

    const response = await POST(webhookRequest(), {
      params: Promise.resolve({ provider: "sandbox" }),
    });
    assert.equal(response.status, 200);
    assert.match(response.headers.get("Cache-Control") ?? "", /no-store/);
    const result = (await response.json()) as WebhookSimulationResponseDTO;
    assert.equal(result.sandbox, true);
    assert.equal(result.simulationOnly, true);
    assert.equal(result.recordsChanged, false);
    assert.equal(result.status, "simulated");
    assert.match(result.message, /no payment or financial records were changed/i);
    assert.equal(network.mock.callCount(), 0);
  });

  it("rejects unsupported providers, invalid signatures, and invalid payloads at the endpoint", async (t) => {
    const saved = process.env;
    t.after(() => {
      process.env = saved;
    });
    process.env = { NODE_ENV: "test", PAYMENT_PROVIDER_WEBHOOK_SECRET: SECRET };
    const network = t.mock.method(globalThis, "fetch", async () => {
      throw new Error("Rejected sandbox events must never access the network.");
    });
    for (const [provider, body, signature, status, code] of [
      ["telebirr", RAW_BODY, computeWebhookSignature(RAW_BODY, SECRET), 404, "NOT_FOUND"],
      ["sandbox", RAW_BODY, null, 401, "UNAUTHORIZED"],
      ["sandbox", RAW_BODY, "0".repeat(64), 401, "UNAUTHORIZED"],
      ["sandbox", "{", computeWebhookSignature("{", SECRET), 400, "BAD_REQUEST"],
      ["sandbox", "{}", computeWebhookSignature("{}", SECRET), 422, "UNPROCESSABLE_ENTITY"],
    ] as const) {
      const response = await POST(webhookRequest(body, signature), {
        params: Promise.resolve({ provider }),
      });
      assert.equal(response.status, status);
      assert.equal(((await response.json()) as WebhookErrorResponse).error.code, code);
      assert.match(response.headers.get("Cache-Control") ?? "", /no-store/);
    }
    assert.equal(network.mock.callCount(), 0);
  });

  it("fails closed when the webhook secret is absent", async (t) => {
    const saved = process.env;
    t.after(() => {
      process.env = saved;
    });
    process.env = { NODE_ENV: "test" };
    const response = await POST(webhookRequest(), {
      params: Promise.resolve({ provider: "sandbox" }),
    });
    assert.equal(response.status, 503);
    assert.equal(
      ((await response.json()) as WebhookErrorResponse).error.code,
      "SERVICE_UNAVAILABLE",
    );
  });

  it("returns a safe error if reading the request fails", async (t) => {
    const saved = process.env;
    t.after(() => {
      process.env = saved;
    });
    process.env = { NODE_ENV: "test", PAYMENT_PROVIDER_WEBHOOK_SECRET: SECRET };
    const request = webhookRequest();
    t.mock.method(request, "text", async () => {
      throw new Error("fictional-private-detail");
    });
    const response = await POST(request, { params: Promise.resolve({ provider: "sandbox" }) });
    assert.equal(response.status, 500);
    const result = (await response.json()) as WebhookErrorResponse;
    assert.equal(result.error.code, "INTERNAL_ERROR");
    assert.equal(JSON.stringify(result).includes("fictional-private-detail"), false);
  });
});
