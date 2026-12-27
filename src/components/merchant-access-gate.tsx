import Link from "next/link";
import { AuthLayout } from "@/components/auth/auth-layout";
import {
  ArrowRightIcon,
  BuildingIcon,
  CircleAlertIcon,
  LockIcon,
  UserIcon,
} from "@/components/icons";
import { WorkspaceShell } from "@/components/workspace/workspace-shell";
import type { MerchantGateContext } from "@/lib/payments/server-page";

export function MerchantAccessGate({ context }: { context: MerchantGateContext }) {
  if (context.mode === "unauthenticated") {
    const signInHref = `/sign-in?next=${encodeURIComponent(context.nextPath)}`;
    return (
      <AuthLayout
        title="Sign in to manage payments"
        description="Your merchant workspace requires an authenticated account."
      >
        <div className="empty-state">
          <span className="empty-state-icon" aria-hidden="true">
            <LockIcon size={22} />
          </span>
          <strong>Authentication required</strong>
          <p>
            Sign in to create payment requests, review submitted references, and view recorded
            transactions.
          </p>
        </div>
        <div className="form-actions" style={{ justifyContent: "center", marginTop: "1rem" }}>
          <Link className="button button-primary" href={signInHref}>
            Sign in
            <ArrowRightIcon size={16} />
          </Link>
          <Link className="button button-secondary" href="/sign-up">
            Create account
          </Link>
        </div>
      </AuthLayout>
    );
  }

  if (context.mode === "workspace_error") {
    return (
      <WorkspaceShell email={context.email}>
        <section className="panel">
          <div className="empty-state empty-state-danger" role="alert">
            <span className="empty-state-icon" aria-hidden="true">
              <CircleAlertIcon size={22} />
            </span>
            <strong>We couldn&apos;t load your merchant workspace</strong>
            <p>{context.message}</p>
            <Link className="button button-secondary" href="/workspace">
              Open account &amp; workspace
            </Link>
          </div>
        </section>
      </WorkspaceShell>
    );
  }

  const needsProfile = context.mode === "needs_profile";
  return (
    <WorkspaceShell email={context.email}>
      <section className="panel">
        <div className="empty-state">
          <span className="empty-state-icon" aria-hidden="true">
            {needsProfile ? <UserIcon size={22} /> : <BuildingIcon size={22} />}
          </span>
          <strong>
            {needsProfile ? "Create your profile first" : "Set up your merchant workspace"}
          </strong>
          <p>
            {needsProfile
              ? "Complete your account profile and merchant workspace before creating payment requests or reviewing submissions."
              : "You are signed in, but this account does not own a merchant workspace yet."}
          </p>
          <Link className="button button-primary" href="/workspace">
            {needsProfile ? "Complete setup in workspace" : "Create merchant workspace"}
            <ArrowRightIcon size={16} />
          </Link>
        </div>
      </section>
    </WorkspaceShell>
  );
}
