"use client";

import Link from "next/link";
import { type FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { formatETB } from "@/lib/demo-store";
import { useDemoStore } from "@/lib/use-demo-store";

export default function NewRequestPage() {
  const router = useRouter();
  const { createRequest } = useDemoStore();
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [expiry, setExpiry] = useState("24");
  const [error, setError] = useState("");

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const amountNumber = Number(amount);
    if (!description.trim()) return setError("Add a short description for this request.");
    if (!Number.isFinite(amountNumber) || amountNumber <= 0 || amountNumber > 10000000) {
      return setError("Enter a valid amount greater than 0 ETB.");
    }
    const result = createRequest({
      description,
      amountBirr: amountNumber,
      expiresInHours: expiry === "never" ? null : Number(expiry),
    });
    if (!result.ok) {
      return setError(result.message);
    }
    router.push(`/requests?created=${encodeURIComponent(result.request.publicCode)}`);
  }

  return (
    <AppShell active="requests" title="Create payment request" description="Set the amount and share a link with your customer.">
      <div className="form-layout">
        <form className="panel form-panel" onSubmit={handleSubmit}>
          <div className="form-section-title"><span className="step-number">1</span><div><h2>Request details</h2><p>Tell the customer what they&apos;re paying for.</p></div></div>
          <label className="field-label" htmlFor="description">Description</label>
          <input id="description" className="text-input" value={description} onChange={(event) => setDescription(event.target.value)} placeholder="e.g. Lunch order · Table 04" maxLength={100} required />
          <label className="field-label" htmlFor="amount">Amount (ETB)</label>
          <div className="amount-input-wrap"><span>ETB</span><input id="amount" className="text-input amount-input" type="number" min="0.01" max="10000000" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="0.00" required /></div>
          <label className="field-label" htmlFor="expiry">Request expires</label>
          <select id="expiry" className="text-input" value={expiry} onChange={(event) => setExpiry(event.target.value)}>
            <option value="3">In 3 hours</option><option value="24">In 24 hours</option><option value="72">In 3 days</option><option value="never">No expiry</option>
          </select>
          {error ? <p className="form-error" role="alert">{error}</p> : null}
          <div className="form-actions"><Link href="/requests" className="button button-secondary">Cancel</Link><button className="button button-primary" type="submit">Create request <span>→</span></button></div>
        </form>
        <aside className="side-help">
          <div className="help-icon">↗</div><h3>What happens next?</h3>
          <p>ReceiptIQ creates a customer-facing link. The customer pays using their existing banking app, then submits a transaction reference.</p>
          <div className="preview-amount"><small>REQUEST PREVIEW</small><strong>{amount && Number(amount) > 0 ? formatETB(Math.round(Number(amount) * 100)) : "ETB 0.00"}</strong><span>{description || "Your description"}</span></div>
          <p className="muted-small">Submissions are pending review. This prototype does not connect to a bank or independently verify transfers.</p>
        </aside>
      </div>
    </AppShell>
  );
}
