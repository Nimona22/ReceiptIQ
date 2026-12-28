import Link from "next/link";
import type { ReactNode } from "react";
import { Brand } from "@/components/brand";
import { UserIcon } from "@/components/icons";
import { SignOutButton } from "@/components/workspace/sign-out-button";

const workspaceNavLinks = [
  { href: "/", label: "Dashboard" },
  { href: "/requests", label: "Requests" },
  { href: "/review", label: "Review" },
  { href: "/transactions", label: "Transactions" },
  { href: "/receipts", label: "Receipts" },
  { href: "/reports", label: "Reports" },
] as const;

export function WorkspaceShell({ email, children }: { email: string | null; children: ReactNode }) {
  return (
    <div className="workspace-page">
      <a className="skip-link" href="#workspace-content">
        Skip to workspace content
      </a>
      <header className="workspace-header">
        <div className="workspace-header-inner">
          <div className="workspace-header-left">
            <Link href="/" className="workspace-brand" aria-label="ReceiptIQ home">
              <Brand tone="light" size={30} />
            </Link>
            <nav className="workspace-header-nav" aria-label="Merchant workspace">
              {workspaceNavLinks.map((item) => (
                <Link key={item.href} href={item.href} className="workspace-header-link">
                  {item.label}
                </Link>
              ))}
            </nav>
          </div>
          <div className="workspace-header-right">
            <span className="workspace-account" title={email ?? "Signed in"}>
              <UserIcon size={15} aria-hidden="true" />
              <span className="workspace-account-email">{email ?? "Signed in"}</span>
            </span>
            <SignOutButton />
          </div>
        </div>
      </header>
      <main id="workspace-content" className="workspace-content" tabIndex={-1}>
        {children}
      </main>
    </div>
  );
}
