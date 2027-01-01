import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthLayout } from "@/components/auth/auth-layout";
import { SignUpForm } from "@/components/auth/sign-up-form";
import { SupabaseSetupNotice } from "@/components/auth/supabase-setup-notice";
import { ArrowLeftIcon } from "@/components/icons";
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

export default async function SignUpPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const next = sanitizeNextPath(firstParam(params.next));
  const configured = isSupabaseConfigured();

  if (configured) {
    const supabase = await createServerSupabaseClient();
    const identity = await getVerifiedIdentity(supabase);
    if (identity) redirect(next);
  }

  return (
    <AuthLayout
      title="Create your account"
      description="Use email and password. Email confirmation may be required before you can sign in."
    >
      {!configured ? <SupabaseSetupNotice /> : <SignUpForm next={next} />}
      <p className="auth-back">
        <Link className="text-link auth-back-link" href="/">
          <ArrowLeftIcon size={15} />
          {configured ? "Back to ReceiptIQ" : "Back to browser demo"}
        </Link>
      </p>
    </AuthLayout>
  );
}
