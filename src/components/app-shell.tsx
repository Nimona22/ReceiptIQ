import Link from "next/link";
import type { ReactNode } from "react";

type AppShellProps = {
  children: ReactNode;
  active: "dashboard" | "requests" | "review";
  title: string;
  description: string;
  action?: ReactNode;
};

const navigation = [
  { href: "/", label: "Overview", key: "dashboard", icon: "⌂" },
  { href: "/requests", label: "Payment requests", key: "requests", icon: "▤" },
  { href: "/review", label: "Review queue", key: "review", icon: "✓" },
] as const;

export function AppShell({ children, active, title, description, action }: AppShellProps) {
  return (
    <div className="app-layout">
      <aside className="sidebar">
        <Link href="/" className="brand">
          <span className="brand-mark">R</span>
          <span>Receipt<span className="brand-light">IQ</span></span>
        </Link>

        <div className="workspace-switcher">
          <span className="workspace-avatar">CS</span>
          <span className="workspace-copy">
            <strong>Campus Store</strong>
            <small>Merchant workspace</small>
          </span>
          <span className="workspace-chevron">⌄</span>
        </div>

        <p className="nav-label">WORKSPACE</p>
        <nav className="nav-list" aria-label="Main navigation">
          {navigation.map((item) => (
            <Link
              key={item.key}
              href={item.href}
              className={active === item.key ? "nav-item active" : "nav-item"}
            >
              <span className="nav-icon">{item.icon}</span>
              {item.label}
              {item.key === "review" ? <span className="nav-dot" /> : null}
            </Link>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <Link href="/workspace" className="sidebar-workspace-link">
            Account &amp; workspace <span>→</span>
          </Link>
          <div className="demo-indicator"><span /> Demo workspace</div>
          <div className="profile-chip">
            <span className="profile-avatar">AM</span>
            <span><strong>Abebe Mekonnen</strong><small>Shop owner</small></span>
          </div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumb">Workspace <span>/</span> {title}</div>
          <div className="topbar-right">
            <span className="demo-pill">DEMO DATA</span>
            <span className="topbar-avatar">AM</span>
          </div>
        </header>

        <div className="page-content">
          <div className="page-heading">
            <div>
              <p className="eyebrow">CAMPUS STORE · MERCHANT</p>
              <h1>{title}</h1>
              <p className="page-description">{description}</p>
            </div>
            {action ? <div className="page-action">{action}</div> : null}
          </div>
          <div className="demo-notice">
            <span className="notice-icon">i</span>
            <p><strong>Prototype mode:</strong> records are saved in this browser only. Payments are not bank-verified. Manual confirmation means the merchant reviewed the payment outside ReceiptIQ.</p>
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}
