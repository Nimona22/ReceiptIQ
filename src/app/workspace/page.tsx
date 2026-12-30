import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthLayout } from "@/components/auth/auth-layout";
import { SupabaseSetupNotice } from "@/components/auth/supabase-setup-notice";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  BuildingIcon,
  CircleAlertIcon,
  InfoIcon,
  ReceiptTextIcon,
  UserIcon,
} from "@/components/icons";
import { MerchantForm } from "@/components/workspace/merchant-form";
import { ProfileForm } from "@/components/workspace/profile-form";
import { WorkspaceShell } from "@/components/workspace/workspace-shell";
import { getVerifiedIdentity } from "@/lib/auth/flows";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { loadWorkspace } from "@/lib/workspace/service";

export const dynamic = "force-dynamic";

export default async function WorkspacePage() {
  if (!isSupabaseConfigured()) {
    return (
      <AuthLayout
        title="Account workspace"
        description="This area requires Supabase authentication configuration."
      >
        <SupabaseSetupNotice />
        <p className="auth-back">
          <Link className="text-link auth-back-link" href="/">
            <ArrowLeftIcon size={15} />
            Back to browser demo
          </Link>
        </p>
      </AuthLayout>
    );
  }

  const supabase = await createServerSupabaseClient();
  const identity = await getVerifiedIdentity(supabase);

  if (!identity) {
    redirect(`/sign-in?next=${encodeURIComponent("/workspace")}`);
  }

  const workspace = await loadWorkspace(supabase, identity);
  const profile = workspace.ok ? workspace.profile : null;
  const merchant = workspace.ok ? workspace.merchant : null;

  return (
    <WorkspaceShell email={identity.email}>
      <div className="workspace-heading">
        <h1>Account &amp; workspace</h1>
        <p className="page-description">Manage your personal profile and merchant details.</p>
      </div>

      <div className="prototype-notice" role="note">
        <InfoIcon size={16} />
        <p>
          Payment requests, submissions, and manual reviews are saved to your merchant workspace.
          Automatic bank verification is unavailable. Only an authorized payment provider can verify
          a payment.
        </p>
      </div>

      {!workspace.ok ? (
        <section className="panel">
          <div className="empty-state empty-state-danger" role="alert">
            <span className="empty-state-icon" aria-hidden="true">
              <CircleAlertIcon size={22} />
            </span>
            <strong>We couldn&apos;t load your workspace</strong>
            <p>{workspace.message}</p>
          </div>
        </section>
      ) : (
        <div className="workspace-grid">
          <section className="panel workspace-card" aria-labelledby="profile-card-title">
            <div className="panel-heading workspace-card-heading">
              <span className="workspace-card-icon" aria-hidden="true">
                <UserIcon size={18} />
              </span>
              <div>
                <h2 id="profile-card-title">Profile</h2>
                <p>Your profile is visible only to your account.</p>
              </div>
            </div>
            <div className="workspace-card-body">
              {profile ? (
                <>
                  <dl className="workspace-details">
                    <div>
                      <dt>Display name</dt>
                      <dd>{profile.display_name || "Not set"}</dd>
                    </div>
                    <div>
                      <dt>Account role</dt>
                      <dd>{profile.role}</dd>
                    </div>
                    <div>
                      <dt>Account email</dt>
                      <dd>{identity.email ?? "—"}</dd>
                    </div>
                  </dl>
                  <ProfileForm
                    key={`profile-${profile.updated_at}`}
                    defaultDisplayName={profile.display_name ?? ""}
                    submitLabel="Update profile"
                  />
                </>
              ) : (
                <>
                  <p className="helper-note">
                    Your profile starts with the customer role. Create a workspace to manage a
                    store.
                  </p>
                  <ProfileForm
                    key="profile-create"
                    defaultDisplayName=""
                    submitLabel="Create profile"
                  />
                </>
              )}
            </div>
          </section>

          <section className="panel workspace-card" aria-labelledby="merchant-card-title">
            <div className="panel-heading workspace-card-heading">
              <span className="workspace-card-icon" aria-hidden="true">
                <BuildingIcon size={18} />
              </span>
              <div>
                <h2 id="merchant-card-title">Merchant workspace</h2>
                <p>
                  {merchant
                    ? "This account owns the workspace."
                    : "Set up your store to manage payment requests."}
                </p>
              </div>
            </div>
            <div className="workspace-card-body">
              {!profile ? (
                <p className="helper-note">
                  Create your profile first, then you can set up your merchant workspace.
                </p>
              ) : merchant ? (
                <>
                  <dl className="workspace-details">
                    <div>
                      <dt>Workspace name</dt>
                      <dd>{merchant.display_name}</dd>
                    </div>
                    <div>
                      <dt>Business type</dt>
                      <dd>{merchant.business_type || "Not specified"}</dd>
                    </div>
                    <div>
                      <dt>Owner</dt>
                      <dd className="reference-value">{merchant.owner_user_id}</dd>
                    </div>
                  </dl>
                  <MerchantForm
                    key={`merchant-update-${merchant.updated_at}`}
                    mode="update"
                    defaultDisplayName={merchant.display_name}
                    defaultBusinessType={merchant.business_type ?? ""}
                    submitLabel="Update workspace"
                  />
                </>
              ) : (
                <>
                  <p className="helper-note">You can own one workspace with this account.</p>
                  <MerchantForm
                    key="merchant-create"
                    mode="create"
                    defaultDisplayName=""
                    defaultBusinessType=""
                    submitLabel="Create merchant workspace"
                  />
                </>
              )}
            </div>
          </section>
        </div>
      )}

      <section className="panel workspace-demo-panel" aria-labelledby="workspace-next-title">
        <div className="workspace-demo-copy">
          <span className="workspace-card-icon" aria-hidden="true">
            <ReceiptTextIcon size={18} />
          </span>
          <div>
            <h2 id="workspace-next-title">
              {merchant ? "Open merchant workspace" : "Complete workspace setup"}
            </h2>
            <p className="helper-note">
              {merchant
                ? "Create payment requests, review submitted references manually, and track recorded income."
                : "Create your profile and merchant workspace above to unlock payment requests, manual review, and transaction summaries."}
            </p>
          </div>
        </div>
        {merchant ? (
          <div className="workspace-demo-actions">
            <Link className="button button-secondary" href="/requests">
              Requests
            </Link>
            <Link className="button button-secondary" href="/review">
              Review queue
            </Link>
            <Link className="button button-secondary" href="/transactions">
              Transactions
            </Link>
            <Link className="button button-secondary" href="/receipts">
              Receipts
            </Link>
            <Link className="button button-secondary" href="/reports">
              Reports
            </Link>
            <Link className="button button-secondary" href="/requests/new">
              New request
            </Link>
            <Link className="button button-forest" href="/">
              Go to dashboard
              <ArrowRightIcon size={16} />
            </Link>
          </div>
        ) : null}
      </section>
    </WorkspaceShell>
  );
}
