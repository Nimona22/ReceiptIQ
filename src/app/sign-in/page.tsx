import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthLayout } from "@/components/auth/auth-layout";
import { SignInForm } from "@/components/auth/sign-in-form";
import { SupabaseSetupNotice } from "@/components/auth/supabase-setup-notice";
import { ArrowLeftIcon, CircleAlertIcon, CheckCircleIcon } from "@/components/icons";
import { getAuthPageMessage } from "@/lib/auth/errors";
import { getVerifiedIdentity } from "@/lib/auth/flows";
import { sanitizeNextPath } from "@/lib/auth/routing";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function firstParam(value: string | string[] | undefined): string | null {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value[0] ?? null;
  return null;
}

export default async function SignInPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const next = sanitizeNextPath(firstParam(params.next));
  const error = firstParam(params.error);
  const status = firstParam(params.status);
  const message = getAuthPageMessage({ error, status });
  const configured = isSupabaseConfigured();

  if (configured) {
    const supabase = await createServerSupabaseClient();
    const identity = await getVerifiedIdentity(supabase);
    if (identity) redirect(next);
  }

  return (
    <AuthLayout title="Sign in" description="Access your ReceiptIQ account and merchant workspace.">
      {!configured ? (
        <SupabaseSetupNotice />
      ) : (
        <>
          {message ? (
            <div
              className={`form-feedback auth-notice ${error ? "is-error" : "is-success"}`}
              role={error ? "alert" : "status"}
            >
              {error ? (
                <CircleAlertIcon size={17} aria-hidden="true" />
              ) : (
                <CheckCircleIcon size={17} aria-hidden="true" />
              )}
              <span>{message}</span>
            </div>
          ) : null}
          <SignInForm next={next} />
        </>
      )}
      <p className="auth-back">
        <Link className="text-link auth-back-link" href="/">
          <ArrowLeftIcon size={15} />
          {configured ? "Back to ReceiptIQ" : "Back to browser demo"}
        </Link>
      </p>
    </AuthLayout>
  );
}
