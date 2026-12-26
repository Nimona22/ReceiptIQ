import Link from "next/link";
import type { ReactNode } from "react";

export function AuthLayout({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <main className="auth-page">
      <div className="auth-card">
        <Link href="/" className="customer-brand" aria-label="ReceiptIQ home">
          Receipt<span>IQ</span>
        </Link>
        <h1>{title}</h1>
        <p className="auth-description">{description}</p>
        {children}
      </div>
      <p className="auth-footnote">
        The payment-request demo still stores its records in this browser only. Account and merchant workspace data is
        separate from the demo store.
      </p>
    </main>
  );
}
