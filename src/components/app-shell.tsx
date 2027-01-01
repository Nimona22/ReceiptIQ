"use client";

import Link from "next/link";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Brand } from "@/components/brand";
import {
  ArrowUpRightIcon,
  BanknoteIcon,
  BuildingIcon,
  InboxIcon,
  LayoutDashboardIcon,
  ListChecksIcon,
  MenuIcon,
  UserIcon,
  ReceiptTextIcon,
  TrendingUpIcon,
  XIcon,
  type IconComponent,
} from "@/components/icons";

type AppShellProps = {
  children: ReactNode;
  active: "dashboard" | "requests" | "review" | "transactions" | "receipts" | "reports";
  title: string;
  description: ReactNode;
  action?: ReactNode;
  pendingCount?: number;
  mode?: "demo" | "live";
  merchantName?: string;
  merchantSubtitle?: string;
  userName?: string;
  userSubtitle?: string;
};

const navigation: ReadonlyArray<{
  href: string;
  label: string;
  key: AppShellProps["active"];
  icon: IconComponent;
}> = [
  { href: "/", label: "Overview", key: "dashboard", icon: LayoutDashboardIcon },
  { href: "/requests", label: "Payment requests", key: "requests", icon: ReceiptTextIcon },
  { href: "/review", label: "Review queue", key: "review", icon: ListChecksIcon },
  { href: "/transactions", label: "Transactions", key: "transactions", icon: BanknoteIcon },
  { href: "/receipts", label: "Receipts", key: "receipts", icon: InboxIcon },
  { href: "/reports", label: "Reports", key: "reports", icon: TrendingUpIcon },
];

function initialsForSidebar(name: string): string {
  const parts = name
    .replace(/[^\p{L}\p{N} ]/gu, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "MQ";
  return parts
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

function SidebarContent({
  active,
  pendingCount,
  hideBrand = false,
  onNavigate,
  merchantName = "Campus Store",
  merchantSubtitle = "Demo workspace",
  userName = "Abebe Mekonnen",
  userSubtitle = "Demo merchant",
}: {
  active: AppShellProps["active"];
  pendingCount?: number;
  hideBrand?: boolean;
  onNavigate?: () => void;
  merchantName?: string;
  merchantSubtitle?: string;
  userName?: string;
  userSubtitle?: string;
}) {
  return (
    <>
      {!hideBrand ? (
        <Link
          href="/"
          className="sidebar-brand"
          onClick={onNavigate}
          aria-label="ReceiptIQ overview"
        >
          <Brand tone="light" size={34} />
        </Link>
      ) : null}

      <div className="workspace-identity">
        <BuildingIcon />
        <span>
          {merchantName}
          <small>{merchantSubtitle}</small>
        </span>
      </div>

      <nav className="sidebar-nav" aria-label="Merchant workspace">
        {navigation.map((item) => {
          const Icon = item.icon;
          const isActive = active === item.key;
          return (
            <Link
              key={item.key}
              href={item.href}
              className={isActive ? "nav-item is-active" : "nav-item"}
              aria-current={isActive ? "page" : undefined}
              onClick={onNavigate}
            >
              <Icon size={18} strokeWidth={1.9} className="nav-item-icon" />
              <span className="nav-item-label">{item.label}</span>
              {item.key === "review" && pendingCount ? (
                <span className="nav-count">
                  {pendingCount}
                  <span className="sr-only"> awaiting review</span>
                </span>
              ) : null}
            </Link>
          );
        })}
      </nav>

      <div className="sidebar-bottom">
        <Link href="/workspace" className="sidebar-account-link" onClick={onNavigate}>
          <UserIcon size={18} /> Account &amp; workspace
          <ArrowUpRightIcon size={16} />
        </Link>

        <div className="sidebar-profile">
          <span className="profile-avatar" aria-hidden="true">
            {initialsForSidebar(userName)}
          </span>
          <span className="sidebar-profile-copy">
            <strong>{userName}</strong>
            <small>{userSubtitle}</small>
          </span>
        </div>
      </div>
    </>
  );
}

export function AppShell({
  children,
  active,
  title,
  description,
  action,
  pendingCount,
  mode = "demo",
  merchantName,
  merchantSubtitle,
  userName,
  userSubtitle,
}: AppShellProps) {
  const resolvedMerchantName = merchantName ?? "Campus Store";
  const resolvedMerchantSubtitle =
    merchantSubtitle ?? (mode === "live" ? "Merchant workspace" : "Demo workspace");
  const resolvedUserName = userName ?? (mode === "live" ? "Merchant owner" : "Abebe Mekonnen");
  const resolvedUserSubtitle = userSubtitle ?? (mode === "live" ? "Signed in" : "Demo merchant");
  const [menuOpen, setMenuOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const trigger = triggerRef.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setMenuOpen(false);
        return;
      }
      if (event.key !== "Tab") return;
      const panel = panelRef.current;
      if (!panel) return;
      const focusable = Array.from(
        panel.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => element.getClientRects().length > 0);
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    const handleResize = () => {
      if (window.matchMedia("(min-width: 1024px)").matches) setMenuOpen(false);
    };

    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("resize", handleResize);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", handleResize);
      trigger?.focus();
    };
  }, [menuOpen]);

  return (
    <div className="app-layout">
      <a className="skip-link" href="#main-content">
        Skip to main content
      </a>

      <aside className="sidebar" aria-label="ReceiptIQ workspace">
        <SidebarContent
          active={active}
          pendingCount={pendingCount}
          merchantName={resolvedMerchantName}
          merchantSubtitle={resolvedMerchantSubtitle}
          userName={resolvedUserName}
          userSubtitle={resolvedUserSubtitle}
        />
      </aside>

      <header className="mobile-header" inert={menuOpen}>
        <Link href="/" className="mobile-brand" aria-label="ReceiptIQ overview">
          <Brand tone="light" size={30} />
        </Link>
        <button
          ref={triggerRef}
          type="button"
          className="mobile-menu-button"
          onClick={() => setMenuOpen(true)}
          aria-label="Open navigation menu"
          aria-expanded={menuOpen}
          aria-controls={menuOpen ? "mobile-navigation" : undefined}
        >
          <MenuIcon size={18} />
          <span>Menu</span>
        </button>
      </header>

      {menuOpen ? (
        <div className="drawer-root">
          <button
            type="button"
            className="drawer-backdrop"
            aria-hidden="true"
            tabIndex={-1}
            onClick={() => setMenuOpen(false)}
          />
          <div
            ref={panelRef}
            id="mobile-navigation"
            className="drawer-panel"
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
          >
            <div className="drawer-header">
              <Link
                href="/"
                className="drawer-brand"
                onClick={() => setMenuOpen(false)}
                aria-label="ReceiptIQ overview"
              >
                <Brand tone="light" size={32} />
              </Link>
              <button
                ref={closeRef}
                type="button"
                className="drawer-close"
                onClick={() => setMenuOpen(false)}
                aria-label="Close navigation menu"
              >
                <XIcon size={19} />
              </button>
            </div>
            <SidebarContent
              active={active}
              pendingCount={pendingCount}
              hideBrand
              merchantName={resolvedMerchantName}
              merchantSubtitle={resolvedMerchantSubtitle}
              userName={resolvedUserName}
              userSubtitle={resolvedUserSubtitle}
              onNavigate={() => setMenuOpen(false)}
            />
          </div>
        </div>
      ) : null}

      <div className="main-area" inert={menuOpen}>
        <main id="main-content" className="page-content" tabIndex={-1}>
          <div className="demo-notice" role="note">
            <span
              className={mode === "live" ? "notice-dot notice-dot-live" : "notice-dot"}
              aria-hidden="true"
            />
            {mode === "live" ? (
              <p>
                <strong>Manual review mode</strong> No live payment provider is connected. Sandbox
                simulations never change payments or financial records.
              </p>
            ) : (
              <p>
                <strong>Browser demo</strong> Use fictional data. Records stay in this browser. No
                bank verification.
              </p>
            )}
          </div>

          <div className="page-heading">
            <div className="page-heading-copy">
              <h1>{title}</h1>
              <p className="page-description">{description}</p>
            </div>
            {action ? <div className="page-action">{action}</div> : null}
          </div>

          {children}
        </main>
      </div>
    </div>
  );
}
