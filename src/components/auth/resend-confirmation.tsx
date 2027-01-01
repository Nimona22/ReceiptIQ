"use client";

import { useEffect, useState } from "react";
import { MailIcon } from "@/components/icons";
import { resendConfirmationEmail } from "@/lib/auth/flows";
import { buildEmailRedirectTo } from "@/lib/auth/urls";
import { createBrowserSupabaseClient } from "@/lib/supabase/browser";

export type ResendConfirmationProps = {
  email: string;
  next: string;
  label?: string;
  cooldownSeconds?: number;
  disabled?: boolean;
  onSent?: () => void;
};

export function ResendConfirmation({
  email,
  next,
  label = "Resend confirmation email",
  cooldownSeconds = 30,
  disabled = false,
  onSent,
}: ResendConfirmationProps) {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [isError, setIsError] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const intervalId = window.setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(intervalId);
  }, [cooldown]);

  async function handleResend() {
    if (pending || cooldown > 0 || disabled) return;

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setMessage("Enter your email address before requesting a new code.");
      setIsError(true);
      return;
    }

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
      const result = await resendConfirmationEmail(
        supabase,
        { email: trimmedEmail },
        { emailRedirectTo },
      );
      setMessage(result.message);
      setIsError(result.status === "error");
      if (result.status === "sent") {
        if (cooldownSeconds > 0) setCooldown(cooldownSeconds);
        onSent?.();
      }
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
        disabled={pending || cooldown > 0 || disabled}
      >
        <MailIcon size={16} />
        {pending ? "Sending…" : cooldown > 0 ? `Resend in ${cooldown}s` : label}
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
