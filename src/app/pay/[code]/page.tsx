"use client";

import Link from "next/link";
import { type FormEvent, useState } from "react";
import { useParams } from "next/navigation";
import { StatusBadge } from "@/components/status-badge";
import {
  MAX_AMOUNT_BIRR,
  formatETB,
  getEffectiveRequestStatus,
  hasActiveSubmission,
} from "@/lib/demo-store";
import { useDemoStore } from "@/lib/use-demo-store";

export default function CustomerPaymentPage() {
  const params = useParams<{ code: string }>();
  const code = params.code;
  const { store, hydrated, submitPayment } = useDemoStore();
  const request = store.requests.find((item) => item.publicCode === code);
  const [name, setName] = useState("");
  const [provider, setProvider] = useState("Telebirr");
  const [reference, setReference] = useState("");
  const [amount, setAmount] = useState("");
  const [error, setError] = useState("");
  const [submitted, setSubmitted] = useState(false);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const amountNumber = Number(amount);
    if (!name.trim() || !reference.trim() || !Number.isFinite(amountNumber) || amountNumber <= 0) {
      setError("Complete all fields with a valid amount.");
      return;
    }
    const result = submitPayment({
      publicCode: code,
      customerName: name,
      provider,
      transactionReference: reference,
      amountBirr: amountNumber,
    });
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setSubmitted(true);
  }

  if (!hydrated) {
    return <main className="customer-page"><div className="customer-card"><p>Loading payment request…</p></div></main>;
  }
  if (!request) {
    return <main className="customer-page"><div className="customer-card"><span className="customer-brand">Receipt<span>IQ</span></span><h1>Request not found</h1><p>This link may be invalid or its demo data may not exist in this browser.</p><Link href="/" className="button button-secondary">Return to demo</Link></div></main>;
  }
  if (submitted) {
    return (
      <main className="customer-page">
        <div className="customer-card success-card">
          <span className="customer-brand">Receipt<span>IQ</span></span>
          <div className="success-mark">✓</div>
          <p className="eyebrow">SUBMISSION RECEIVED</p>
          <h1>Sent for merchant review</h1>
          <p>Your transaction reference has been recorded. This does not mean the payment has been independently verified.</p>
          <div className="customer-total"><small>Submitted amount</small><strong>{formatETB(Math.round(Number(amount) * 100))}</strong></div>
          <StatusBadge status="pending_review" />
        </div>
      </main>
    );
  }

  const effectiveStatus = getEffectiveRequestStatus(request);
  const alreadyPending = effectiveStatus === "pending_review" || effectiveStatus === "submitted" || hasActiveSubmission(request);
  const isClosed =
    effectiveStatus === "expired" ||
    effectiveStatus === "manually_confirmed" ||
    effectiveStatus === "verified" ||
    effectiveStatus === "rejected" ||
    effectiveStatus === "cancelled";

  if (isClosed || alreadyPending) {
    const heading =
      effectiveStatus === "expired"
        ? "This request has expired"
        : effectiveStatus === "manually_confirmed" || effectiveStatus === "verified"
          ? "This request is already closed"
          : effectiveStatus === "rejected"
            ? "This request has been closed"
            : effectiveStatus === "cancelled"
              ? "This request was cancelled"
              : "Submission already pending review";
    const copy =
      effectiveStatus === "expired"
        ? "The expiry window for this payment request has passed. Ask the merchant for a new link before submitting a reference."
        : effectiveStatus === "manually_confirmed"
          ? "The merchant has already manually confirmed a payment for this request. This is a manual record, not bank verification."
          : effectiveStatus === "verified"
            ? "This payment request has been verified by an authorized payment provider."
            : effectiveStatus === "rejected"
              ? "A previous submission for this request was rejected. Contact the merchant if you need a new payment link."
              : effectiveStatus === "cancelled"
                ? "The merchant cancelled this payment request. No further references can be submitted."
                : "A transaction reference has already been submitted for this request and is awaiting merchant review.";

    return (
      <main className="customer-page">
        <div className="customer-card success-card">
          <span className="customer-brand">Receipt<span>IQ</span></span>
          <p className="eyebrow">PAYMENT REQUEST · CAMPUS STORE</p>
          <h1>{heading}</h1>
          <p>{copy}</p>
          <div className="customer-total">
            <small>{request.description}</small>
            <strong>{formatETB(request.amountMinor)}</strong>
          </div>
          <StatusBadge status={isClosed ? effectiveStatus : "pending_review"} />
        </div>
      </main>
    );
  }

  return (
    <main className="customer-page">
      <div className="customer-card">
        <span className="customer-brand">Receipt<span>IQ</span></span>
        <p className="eyebrow">PAYMENT REQUEST · CAMPUS STORE</p>
        <h1>{request.description}</h1>
        <div className="customer-total"><small>Amount requested</small><strong>{formatETB(request.amountMinor)}</strong></div>
        <p className="customer-instructions">Pay using your usual banking app. Then enter the transaction reference from your payment confirmation below.</p>
        <div className="customer-warning"><strong>Important:</strong> Never share your banking password, PIN or OTP. A screenshot or reference is submitted for merchant review; it is not automatic payment verification.</div>
        <form onSubmit={handleSubmit} className="customer-form">
          <label className="field-label" htmlFor="customer-name">Your name</label>
          <input id="customer-name" className="text-input" value={name} onChange={(event) => setName(event.target.value)} placeholder="Enter your name" maxLength={80} required />
          <label className="field-label" htmlFor="provider">Payment provider</label>
          <select id="provider" className="text-input" value={provider} onChange={(event) => setProvider(event.target.value)}>
            <option>Telebirr</option><option>CBE Birr</option><option>Commercial Bank of Ethiopia</option><option>Other bank</option>
          </select>
          <label className="field-label" htmlFor="transaction-reference">Transaction reference</label>
          <input id="transaction-reference" className="text-input" value={reference} onChange={(event) => setReference(event.target.value)} placeholder="Enter the reference shown by your bank" maxLength={120} required />
          <label className="field-label" htmlFor="submitted-amount">Amount paid (ETB)</label>
          <input id="submitted-amount" className="text-input" type="number" min="0.01" max={MAX_AMOUNT_BIRR} step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder={String(request.amountMinor / 100)} required />
          {error ? <p className="form-error" role="alert">{error}</p> : null}
          <button type="submit" className="button button-primary button-full">Submit payment reference <span>→</span></button>
        </form>
        <p className="customer-footnote">Secure prototype experience · No bank credentials requested</p>
      </div>
    </main>
  );
}
