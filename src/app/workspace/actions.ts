"use server";

import { revalidatePath } from "next/cache";
import { getVerifiedIdentity } from "@/lib/auth/flows";
import type { FormState } from "@/lib/auth/form-state";
import { readFormField } from "@/lib/auth/server-helpers";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { onboardMerchant, saveProfile, updateMerchant } from "@/lib/workspace/service";

const NOT_CONFIGURED = "Authentication is not configured yet.";
const SESSION_EXPIRED = "Your session has expired. Please sign in again.";

export async function saveProfileAction(
  _previousState: FormState,
  formData: FormData,
): Promise<FormState> {
  if (!isSupabaseConfigured()) {
    return { status: "error", message: NOT_CONFIGURED };
  }

  const supabase = await createServerSupabaseClient();
  const identity = await getVerifiedIdentity(supabase);
  if (!identity) {
    return { status: "error", message: SESSION_EXPIRED };
  }

  const result = await saveProfile(supabase, identity, {
    displayName: readFormField(formData, "displayName"),
  });

  if (!result.ok) {
    return { status: "error", message: result.message };
  }

  revalidatePath("/workspace");
  return { status: "success", message: "Profile saved." };
}

export async function onboardMerchantAction(
  _previousState: FormState,
  formData: FormData,
): Promise<FormState> {
  if (!isSupabaseConfigured()) {
    return { status: "error", message: NOT_CONFIGURED };
  }

  const supabase = await createServerSupabaseClient();
  const identity = await getVerifiedIdentity(supabase);
  if (!identity) {
    return { status: "error", message: SESSION_EXPIRED };
  }

  // Only displayName and businessType are read from the form. owner_user_id is
  // derived from the verified identity inside onboardMerchant and enforced by
  // RLS as a backstop.
  const result = await onboardMerchant(supabase, identity, {
    displayName: readFormField(formData, "displayName"),
    businessType: readFormField(formData, "businessType"),
  });

  if (!result.ok) {
    return { status: "error", message: result.message };
  }

  revalidatePath("/workspace");
  return {
    status: "success",
    message: result.idempotent
      ? "Your merchant workspace is ready."
      : "Merchant workspace created.",
  };
}

export async function updateMerchantAction(
  _previousState: FormState,
  formData: FormData,
): Promise<FormState> {
  if (!isSupabaseConfigured()) {
    return { status: "error", message: NOT_CONFIGURED };
  }

  const supabase = await createServerSupabaseClient();
  const identity = await getVerifiedIdentity(supabase);
  if (!identity) {
    return { status: "error", message: SESSION_EXPIRED };
  }

  const result = await updateMerchant(supabase, identity, {
    displayName: readFormField(formData, "displayName"),
    businessType: readFormField(formData, "businessType"),
  });

  if (!result.ok) {
    return { status: "error", message: result.message };
  }

  revalidatePath("/workspace");
  return { status: "success", message: "Workspace updated." };
}
