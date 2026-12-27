import Link from "next/link";
import { Brand } from "@/components/brand";
import { ArrowLeftIcon, CompassIcon, ReceiptTextIcon } from "@/components/icons";

export default function NotFound() {
  return (
    <div className="status-page">
      <a className="skip-link" href="#status-content">
        Skip to content
      </a>
      <header className="status-topbar">
        <Link href="/" className="status-brand" aria-label="ReceiptIQ home">
          <Brand tone="dark" size={30} />
        </Link>
      </header>
      <main id="status-content" className="status-main" tabIndex={-1}>
        <div className="status-card">
          <span className="status-icon neutral" aria-hidden="true">
            <CompassIcon size={26} />
          </span>
          <h1>We couldn&apos;t find that page</h1>
          <p>
            Check the address or return to your overview to find a payment request.
          </p>
          <div className="status-actions">
            <Link href="/" className="button button-primary">
              <ReceiptTextIcon size={16} />
              Go to overview
            </Link>
            <Link href="/requests" className="button button-secondary">
              <ArrowLeftIcon size={15} />
              Payment requests
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
