export function SupabaseSetupNotice() {
  return (
    <div className="feedback-banner error auth-notice" role="alert">
      <span>
        Authentication is not configured. Add <code>NEXT_PUBLIC_SUPABASE_URL</code> and{" "}
        <code>NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code> to <code>.env.local</code>, then restart the dev server.
        See <code>.env.example</code> and the README setup notes.
      </span>
    </div>
  );
}
