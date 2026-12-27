import Link from "next/link";
import type { ReactNode } from "react";
import { Brand, Engraving } from "@/components/brand";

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
          <h2>One store, one workspace.</h2>
          <p>
            Manage your profile and merchant details here. Payment requests and manual reviews stay in the
            browser demo.
          </p>
        </div>
        <Engraving />
        <p className="auth-aside-foot">ReceiptIQ for campus merchants</p>
      </aside>

      <section id="auth-content" className="auth-main" tabIndex={-1} aria-label={title}>
        <div className="auth-panel">
          <Link href="/" className="auth-mobile-brand" aria-label="ReceiptIQ home">
            <Brand tone="dark" size={30} />
          </Link>
          <h1>{title}</h1>
          <p className="auth-description">{description}</p>
          {children}
        </div>
        <p className="auth-footnote">
          Signing in does not sync browser demo records. ReceiptIQ never needs your banking credentials.
        </p>
      </section>
    </main>
  );
}
