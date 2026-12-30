"use server";

import { redirect } from "next/navigation";
import { signInWithPassword, signOutAuth, signUpWithPassword } from "@/lib/auth/flows";
import type { FormState } from "@/lib/auth/form-state";
import { sanitizeNextPath } from "@/lib/auth/routing";
import { readFormField, resolveAppUrl } from "@/lib/auth/server-helpers";
import { buildEmailRedirectTo } from "@/lib/auth/urls";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const NOT_CONFIGURED = "Authentication is not configured yet.";

export async function signInAction(
  _previousState: FormState,
  formData: FormData,
): Promise<FormState> {
  if (!isSupabaseConfigured()) {
    return { status: "error", message: NOT_CONFIGURED };
  }

  const next = sanitizeNextPath(readFormField(formData, "next"));
  const supabase = await createServerSupabaseClient();
  const result = await signInWithPassword(supabase, {
    email: readFormField(formData, "email"),
    password: readFormField(formData, "password"),
  });

  if (result.status === "error") {
    return { status: "error", message: result.message };
  }

  redirect(next);
}

export async function signUpAction(
  _previousState: FormState,
  formData: FormData,
): Promise<FormState> {
  if (!isSupabaseConfigured()) {
    return { status: "error", message: NOT_CONFIGURED };
  }

  const next = sanitizeNextPath(readFormField(formData, "next"));
  const appUrl = await resolveAppUrl();
  const emailRedirectTo = buildEmailRedirectTo(appUrl, next);
  if (!emailRedirectTo) {
    return {
      status: "error",
      message: "Sign-up is unavailable because the application URL is not configured.",
    };
  }

  const supabase = await createServerSupabaseClient();
  const result = await signUpWithPassword(
    supabase,
    {
      email: readFormField(formData, "email"),
      password: readFormField(formData, "password"),
      confirmPassword: readFormField(formData, "confirmPassword"),
    },
    { emailRedirectTo },
  );

  if (result.status === "error") {
    return { status: "error", message: result.message };
  }

  if (result.status === "confirmation_required") {
    return {
      status: "confirmation_required",
      email: result.email,
      message: "We sent a confirmation link to your email. Confirm your address, then sign in.",
    };
  }

  // Email confirmation is disabled in Supabase: a session was created.
  redirect(next);
}

export async function signOutAction(
  _previousState: FormState,
  _formData: FormData,
): Promise<FormState> {
  void _previousState;
  void _formData;
  if (!isSupabaseConfigured()) {
    return { status: "error", message: NOT_CONFIGURED };
  }

  const supabase = await createServerSupabaseClient();
  const result = await signOutAuth(supabase);

  if (result.status === "error") {
    return { status: "error", message: result.message };
  }

  redirect("/sign-in?status=signed_out");
}
