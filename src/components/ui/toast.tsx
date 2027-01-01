"use client";

import { useCallback, useEffect, useRef } from "react";
import { CheckCircleIcon, TriangleAlertIcon, XIcon } from "@/components/icons";

export type ToastTone = "success" | "error";

type ToastProps = {
  message: string | null;
  tone?: ToastTone;
  onDismiss: () => void;
};

const AUTO_DISMISS_MS = 4800;

/** Polite live-region notification that dismisses itself and can be closed manually. */
export function Toast({ message, tone = "success", onDismiss }: ToastProps) {
  const dismissRef = useRef(onDismiss);
  dismissRef.current = onDismiss;

  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => dismissRef.current(), AUTO_DISMISS_MS);
    return () => window.clearTimeout(timer);
  }, [message, tone]);

  const dismiss = useCallback(() => dismissRef.current(), []);

  return (
    <div className="toast-region" role="status" aria-live="polite" aria-atomic="true">
      {message ? (
        <div
          className={tone === "error" ? "toast toast-error" : "toast"}
          key={`${tone}-${message}`}
        >
          {tone === "error" ? (
            <TriangleAlertIcon size={18} className="toast-icon" />
          ) : (
            <CheckCircleIcon size={18} className="toast-icon" />
          )}
          <p className="toast-message">{message}</p>
          <button
            type="button"
            className="toast-close"
            onClick={dismiss}
            aria-label="Dismiss notification"
          >
            <XIcon size={16} />
          </button>
        </div>
      ) : null}
    </div>
  );
}
