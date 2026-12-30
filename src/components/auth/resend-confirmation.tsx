"use client";

import { useState } from "react";
import { MailIcon } from "@/components/icons";
import { resendConfirmationEmail } from "@/lib/auth/flows";
import { buildEmailRedirectTo } from "@/lib/auth/urls";
import { createBrowserSupabaseClient } from "@/lib/supabase/browser";

export function ResendConfirmation({ email, next }: { email: string; next: string }) {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [isError, setIsError] = useState(false);

  async function handleResend() {
    setPending(true);
    setMessage(null);
    setIsError(false);

    try {
      const emailRedirectTo = buildEmailRedirectTo(window.location.origin, next);
      if (!emailRedirectTo) {
        setMessage("Unable to build the confirmation link right now.");
        setIsError(true);
        return;
      }
      const supabase = createBrowserSupabaseClient();
      const result = await resendConfirmationEmail(supabase, { email }, { emailRedirectTo });
      setMessage(result.message);
      setIsError(result.status === "error");
    } catch {
      setMessage("We couldn't resend the confirmation email right now. Please try again.");
      setIsError(true);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="resend-confirmation">
      <button
        className="button button-secondary"
        type="button"
        onClick={handleResend}
        disabled={pending}
      >
        <MailIcon size={16} />
        {pending ? "Sending…" : "Resend confirmation email"}
      </button>
      {message ? (
        <p
          className={isError ? "form-error resend-message" : "form-success resend-message"}
          role={isError ? "alert" : "status"}
        >
          {message}
        </p>
      ) : null}
    </div>
  );
}
