import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthLayout } from "@/components/auth/auth-layout";
import { SupabaseSetupNotice } from "@/components/auth/supabase-setup-notice";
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
      <AuthLayout title="Account workspace" description="This area requires Supabase authentication configuration.">
        <SupabaseSetupNotice />
        <p className="auth-back">
          <Link className="text-link" href="/">
            ← Back to browser demo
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
        <p className="eyebrow">AUTHENTICATED AREA</p>
        <h1>Account &amp; merchant workspace</h1>
        <p className="page-description">
          Manage your account profile and merchant workspace ownership. This area is authenticated with Supabase.
        </p>
      </div>

      <div className="demo-notice">
        <span className="notice-icon">i</span>
        <p>
          <strong>Demo workflow is separate:</strong> payment requests, customer submissions and the review queue still
          use demo data stored in this browser only. Signing in does not persist or move demo data into Supabase yet.
        </p>
      </div>

      {!workspace.ok ? (
        <section className="panel">
          <div className="empty-state" role="alert">
            <strong>We couldn&apos;t load your workspace</strong>
            <p>{workspace.message}</p>
          </div>
        </section>
      ) : (
        <div className="workspace-grid">
          <section className="panel workspace-card">
            <div className="panel-heading">
              <div>
                <h2>Profile</h2>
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
                    Create your profile to continue. Your account role starts as <strong>customer</strong> and is not
                    editable from the browser. Merchant access comes from owning a merchant workspace row.
                  </p>
                  <ProfileForm key="profile-create" defaultDisplayName="" submitLabel="Create profile" />
                </>
              )}
            </div>
          </section>

          <section className="panel workspace-card">
            <div className="panel-heading">
              <div>
                <h2>Merchant workspace</h2>
                <p>Ownership is tied to your authenticated account on the server.</p>
              </div>
            </div>
            <div className="workspace-card-body">
              {!profile ? (
                <p className="helper-note">Create your profile first, then you can set up your merchant workspace.</p>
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
                  <p className="helper-note">
                    Set up your merchant workspace. The owner is derived from your authenticated session on the server
                    and cannot be assigned to another user. One workspace per account is supported in this phase.
                  </p>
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

      <section className="panel workspace-demo-panel">
        <div>
          <h2>Browser demo</h2>
          <p className="helper-note">
            The existing payment-request and review workflow is still a localStorage demo and does not load records
            from your merchant workspace.
          </p>
        </div>
        <div className="workspace-demo-actions">
          <Link className="button button-secondary" href="/">
            Open browser demo
          </Link>
          <Link className="button button-secondary" href="/requests/new">
            New demo request
          </Link>
        </div>
      </section>
    </WorkspaceShell>
  );
}
