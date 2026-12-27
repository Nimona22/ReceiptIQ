import Link from "next/link";
import type { ReactNode } from "react";
import { Brand } from "@/components/brand";
import { LockIcon, ShieldCheckIcon, UserCheckIcon } from "@/components/icons";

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
      <a className="skip-link" href="#auth-content">
        Skip to form
      </a>

      <aside className="auth-aside" aria-label="About ReceiptIQ">
        <Link href="/" className="auth-aside-brand" aria-label="ReceiptIQ home">
          <Brand tone="light" size={34} />
        </Link>

        <div className="auth-aside-body">
          <div>
            <p className="auth-aside-eyebrow">Receipts that make sense</p>
            <h2>Payment records you can actually trust.</h2>
            <p className="auth-aside-lead">
              ReceiptIQ helps campus merchants request payments, review customer references, and keep manual records
              clearly separate from provider verification.
            </p>
          </div>

          <ul className="auth-points">
            <li className="auth-point">
              <span className="auth-point-icon" aria-hidden="true">
                <UserCheckIcon size={18} />
              </span>
              <span>
                <strong>Manual review, clearly labelled</strong>
                <small>Merchant-confirmed payments show as manually confirmed, never as bank-verified.</small>
              </span>
            </li>
            <li className="auth-point">
              <span className="auth-point-icon" aria-hidden="true">
                <ShieldCheckIcon size={18} />
              </span>
              <span>
                <strong>Provider verification stays separate</strong>
                <small>Only a trusted payment-provider integration can mark a payment verified.</small>
              </span>
            </li>
            <li className="auth-point">
              <span className="auth-point-icon" aria-hidden="true">
                <LockIcon size={18} />
              </span>
              <span>
                <strong>No banking credentials requested</strong>
                <small>We never ask for bank passwords, PINs, one-time codes, or card details.</small>
              </span>
            </li>
          </ul>
        </div>

        <p className="auth-aside-foot">ReceiptIQ · Payment records for campus merchants</p>
      </aside>

      <section id="auth-content" className="auth-main" tabIndex={-1} aria-label={title}>
        <div className="auth-panel">
          <Link href="/" className="auth-mobile-brand" aria-label="ReceiptIQ home">
            <Brand tone="dark" size={30} />
          </Link>
          <p className="eyebrow">Account access</p>
          <h1>{title}</h1>
          <p className="auth-description">{description}</p>
          {children}
        </div>
        <p className="auth-footnote">
          The payment-request demo stores its records in this browser only. Account and merchant workspace data is kept
          separate from the demo store.
        </p>
      </section>
    </main>
  );
}
