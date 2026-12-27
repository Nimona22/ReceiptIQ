import { TriangleAlertIcon } from "@/components/icons";

export function SupabaseSetupNotice() {
  return (
    <div className="setup-notice" role="alert">
      <TriangleAlertIcon size={19} aria-hidden="true" />
      <div>
        <strong>Authentication is not configured</strong>
        <p>
          Add <code>NEXT_PUBLIC_SUPABASE_URL</code> and <code>NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code> to{" "}
          <code>.env.local</code>, then restart the dev server. See <code>.env.example</code> and the README setup
          notes.
        </p>
      </div>
    </div>
  );
}
