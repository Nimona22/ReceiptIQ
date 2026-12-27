import { getVerifiedIdentity } from "@/lib/auth/flows";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { loadWorkspace } from "@/lib/workspace/service";

export type LiveMerchantContext = {
  mode: "live";
  merchant: {
    id: string;
    displayName: string;
    businessType: string | null;
  };
  user: {
    displayName: string | null;
    email: string | null;
  };
};

export type MerchantGateContext =
  | { mode: "unauthenticated"; nextPath: string }
  | { mode: "needs_profile"; email: string | null }
  | { mode: "needs_merchant"; email: string | null; displayName: string | null }
  | { mode: "workspace_error"; email: string | null; message: string };

export type MerchantPageContext = { mode: "demo" } | LiveMerchantContext | MerchantGateContext;

/**
 * Authoritative server-side context check for merchant pages.
 * Never falls back to browser demo mode when Supabase is configured.
 */
export async function resolveMerchantPageContext(nextPath: string): Promise<MerchantPageContext> {
  if (!isSupabaseConfigured()) {
    return { mode: "demo" };
  }

  const supabase = await createServerSupabaseClient();
  const identity = await getVerifiedIdentity(supabase);
  if (!identity) {
    return { mode: "unauthenticated", nextPath };
  }

  const workspace = await loadWorkspace(supabase, identity);
  if (!workspace.ok) {
    return {
      mode: "workspace_error",
      email: identity.email,
      message: workspace.message,
    };
  }

  if (!workspace.profile) {
    return { mode: "needs_profile", email: identity.email };
  }

  if (!workspace.merchant) {
    return {
      mode: "needs_merchant",
      email: identity.email,
      displayName: workspace.profile.display_name,
    };
  }

  return {
    mode: "live",
    merchant: {
      id: workspace.merchant.id,
      displayName: workspace.merchant.display_name,
      businessType: workspace.merchant.business_type,
    },
    user: {
      displayName: workspace.profile.display_name,
      email: identity.email,
    },
  };
}
