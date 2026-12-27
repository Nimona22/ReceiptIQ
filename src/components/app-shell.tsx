"use client";

import Link from "next/link";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Brand } from "@/components/brand";
import {
  ArrowUpRightIcon,
  BuildingIcon,
  LayoutDashboardIcon,
  ListChecksIcon,
  MenuIcon,
  ReceiptTextIcon,
  XIcon,
  type IconComponent,
} from "@/components/icons";

type AppShellProps = {
  children: ReactNode;
  active: "dashboard" | "requests" | "review";
  title: string;
  description: string;
  action?: ReactNode;
  pendingCount?: number;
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
];

function SidebarContent({
  active,
  pendingCount,
  hideBrand = false,
  onNavigate,
}: {
  active: AppShellProps["active"];
  pendingCount?: number;
  hideBrand?: boolean;
  onNavigate?: () => void;
}) {
  return (
    <>
      {!hideBrand ? (
        <Link href="/" className="sidebar-brand" onClick={onNavigate} aria-label="ReceiptIQ overview">
          <Brand tone="light" size={34} />
        </Link>
      ) : null}

      <div className="workspace-identity">
        <span className="workspace-avatar" aria-hidden="true">
          CS
        </span>
        <span className="workspace-identity-copy">
          <strong>Campus Store</strong>
          <small>Merchant workspace</small>
        </span>
        <span className="workspace-tag">Demo</span>
      </div>

      <p className="sidebar-label" id="workspace-nav-label">
        Workspace
      </p>
      <nav className="sidebar-nav" aria-labelledby="workspace-nav-label">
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
          <span className="sidebar-account-icon" aria-hidden="true">
            <BuildingIcon size={16} />
          </span>
          <span className="sidebar-account-copy">
            <strong>Account &amp; workspace</strong>
            <small>Profile and merchant settings</small>
          </span>
          <ArrowUpRightIcon size={15} className="sidebar-account-arrow" />
        </Link>

        <div className="sidebar-demo" role="note">
          <span className="sidebar-demo-dot" aria-hidden="true" />
          <span>
            <strong>Demo workspace</strong>
            <small>Records stay in this browser</small>
          </span>
        </div>

        <div className="sidebar-profile">
          <span className="profile-avatar" aria-hidden="true">
            AM
          </span>
          <span className="sidebar-profile-copy">
            <strong>Abebe Mekonnen</strong>
            <small>Shop owner</small>
          </span>
        </div>
      </div>
    </>
  );
}

export function AppShell({ children, active, title, description, action, pendingCount }: AppShellProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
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
        panel.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'),
      ).filter((element) => element.getClientRects().length > 0);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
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
      triggerRef.current?.focus();
    };
  }, [menuOpen]);

  return (
    <div className="app-layout">
      <a className="skip-link" href="#main-content">
        Skip to main content
      </a>

      <aside className="sidebar" aria-label="ReceiptIQ workspace">
        <SidebarContent active={active} pendingCount={pendingCount} />
      </aside>

      <header className="mobile-header">
        <Link href="/" className="mobile-brand" aria-label="ReceiptIQ overview">
          <Brand tone="dark" size={30} />
        </Link>
        <button
          ref={triggerRef}
          type="button"
          className="mobile-menu-button"
          onClick={() => setMenuOpen(true)}
          aria-label="Open navigation menu"
          aria-expanded={menuOpen}
          aria-controls="mobile-navigation"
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
              <Link href="/" className="drawer-brand" onClick={() => setMenuOpen(false)} aria-label="ReceiptIQ overview">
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
              onNavigate={() => setMenuOpen(false)}
            />
          </div>
        </div>
      ) : null}

      <div className="main-area">
        <header className="topbar">
          <nav className="breadcrumb" aria-label="Breadcrumb">
            <span>Workspace</span>
            <span className="breadcrumb-sep" aria-hidden="true">
              /
            </span>
            <strong aria-current="page">{title}</strong>
          </nav>
          <div className="topbar-right">
            <span className="demo-pill">Demo data</span>
            <span className="topbar-avatar" title="Abebe Mekonnen" aria-hidden="true">
              AM
            </span>
          </div>
        </header>

        <main id="main-content" className="page-content" tabIndex={-1}>
          <div className="page-heading">
            <div className="page-heading-copy">
              <p className="eyebrow">Campus Store · Merchant workspace</p>
              <h1>{title}</h1>
              <p className="page-description">{description}</p>
            </div>
            {action ? <div className="page-action">{action}</div> : null}
          </div>

          <div className="prototype-notice" role="note">
            <ReceiptTextIcon size={16} aria-hidden="true" />
            <p>
              <strong>Browser-local prototype.</strong> Records stay in this browser and payments are not
              bank-verified. Manual confirmation records a merchant review only.
            </p>
          </div>

          {children}
        </main>
      </div>
    </div>
  );
}
