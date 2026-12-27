"use client";

import Link from "next/link";
import { useEffect } from "react";
import { Brand } from "@/components/brand";
import { CircleAlertIcon, RotateCcwIcon } from "@/components/icons";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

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
        <div className="status-card" role="alert">
          <span className="status-icon danger" aria-hidden="true">
            <CircleAlertIcon size={26} />
          </span>
          <p className="eyebrow">Unexpected error</p>
          <h1>Something went wrong</h1>
          <p>
            This view couldn&apos;t be loaded. Your browser-local demo records are still stored in this browser, so you
            can try again safely.
          </p>
          <div className="status-actions">
            <button type="button" className="button button-primary" onClick={reset}>
              <RotateCcwIcon size={16} />
              Try again
            </button>
            <Link href="/" className="button button-secondary">
              Back to overview
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
