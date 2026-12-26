import Link from "next/link";
import type { ReactNode } from "react";
import { SignOutButton } from "@/components/workspace/sign-out-button";

export function WorkspaceShell({ email, children }: { email: string | null; children: ReactNode }) {
  return (
    <div className="workspace-page">
      <header className="workspace-header">
        <Link href="/" className="customer-brand" aria-label="ReceiptIQ home">
          Receipt<span>IQ</span>
        </Link>
        <div className="workspace-header-right">
          <span className="workspace-account-email">{email ?? "Signed in"}</span>
          <SignOutButton />
        </div>
      </header>
      <main className="workspace-content">{children}</main>
    </div>
  );
}
