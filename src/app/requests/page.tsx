"use client";

import Link from "next/link";
import { useState } from "react";
import { AppShell } from "@/components/app-shell";
import { StatusBadge } from "@/components/status-badge";
import { formatDate, formatETB } from "@/lib/demo-store";
import { useDemoStore } from "@/lib/use-demo-store";

export default function RequestsPage() {
  const { store, hydrated } = useDemoStore();
  const [copied, setCopied] = useState<string | null>(null);

  async function copyLink(code: string) {
    const url = `${window.location.origin}/pay/${code}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(code);
      window.setTimeout(() => setCopied(null), 1800);
    } catch {
      window.prompt("Copy this payment link:", url);
    }
  }

  return (
    <AppShell
      active="requests"
      title="Payment requests"
      description="Create requests and share a customer-facing payment link."
      action={<Link className="button button-primary" href="/requests/new">＋ New request</Link>}
    >
      <section className="panel">
        <div className="panel-heading">
          <div><h2>All requests</h2><p>{store.requests.length} requests in this browser demo.</p></div>
          <span className="table-meta">ETB · Amounts shown in birr</span>
        </div>
        {!hydrated ? <div className="loading-line">Loading demo records…</div> : (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Description</th><th>Created</th><th>Amount</th><th>Submissions</th><th>Status</th><th>Share link</th></tr></thead>
              <tbody>
                {store.requests.map((request) => (
                  <tr key={request.id}>
                    <td><strong>{request.description}</strong><small>Code: {request.publicCode}</small></td>
                    <td>{formatDate(request.createdAt)}</td>
                    <td className="money">{formatETB(request.amountMinor)}</td>
                    <td>{request.submissions.length}</td>
                    <td><StatusBadge status={request.status} /></td>
                    <td><button className="small-button" onClick={() => copyLink(request.publicCode)}>{copied === request.publicCode ? "Copied!" : "Copy link"}</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {hydrated && store.requests.length === 0 ? <div className="empty-state"><span>▤</span><strong>No requests yet</strong><p>Create your first payment request to get started.</p></div> : null}
      </section>
      <p className="helper-note">Sharing a link does not initiate a bank transfer. Customers pay through their existing banking app and submit a reference for review.</p>
    </AppShell>
  );
}
