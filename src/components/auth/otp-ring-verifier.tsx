"use client";

import {
  type ClipboardEvent,
  type CSSProperties,
  type KeyboardEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import { verifyOtpAction } from "@/app/auth/actions";
import { CircleAlertIcon } from "@/components/icons";
import type { VerifyOtpType } from "@/lib/auth/flows";
import { INITIAL_OTP_VERIFY_STATE } from "@/lib/auth/form-state";
import { ResendConfirmation } from "./resend-confirmation";

const OTP_LENGTH = 6;
const RESEND_COOLDOWN_SECONDS = 30;
const MIN_ORBIT_DURATION_MS = 600;
const CONVERGE_DURATION_MS = 260;

type VerifierPhase = "row" | "orbit" | "converging" | "verified" | "error";

export type OtpRingVerifierProps = {
  email: string;
  next: string;
  type?: VerifyOtpType;
};

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function OtpRingVerifier({ email, next, type = "signup" }: OtpRingVerifierProps) {
  const [digits, setDigits] = useState<string[]>(() => Array<string>(OTP_LENGTH).fill(""));
  const [phase, setPhase] = useState<VerifierPhase>("row");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [verifiedNextPath, setVerifiedNextPath] = useState<string>(next || "/workspace");

  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const continueRef = useRef<HTMLAnchorElement>(null);
  const mountedRef = useRef(true);
  const verifyingRef = useRef(false);
  const timersRef = useRef<number[]>([]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      for (const timerId of timersRef.current) {
        window.clearTimeout(timerId);
      }
      timersRef.current = [];
    };
  }, []);

  useEffect(() => {
    if (phase === "verified") {
      continueRef.current?.focus();
    }
  }, [phase]);

  function scheduleTimeout(callback: () => void, ms: number) {
    const id = window.setTimeout(() => {
      timersRef.current = timersRef.current.filter((t) => t !== id);
      if (mountedRef.current) callback();
    }, ms);
    timersRef.current.push(id);
  }

  function focusBox(index: number) {
    const clamped = Math.max(0, Math.min(OTP_LENGTH - 1, index));
    inputRefs.current[clamped]?.focus();
  }

  async function submitCode(token: string) {
    if (verifyingRef.current) return;
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setErrorMessage("Enter your email address first.");
      setPhase("error");
      return;
    }

    verifyingRef.current = true;
    setErrorMessage(null);
    setPhase("orbit");

    const startedAt = Date.now();
    const reduced = prefersReducedMotion();

    try {
      const formData = new FormData();
      formData.set("email", trimmedEmail);
      formData.set("token", token);
      formData.set("type", type);
      formData.set("next", next);

      const result = await verifyOtpAction(INITIAL_OTP_VERIFY_STATE, formData);
      if (!mountedRef.current) return;

      const elapsed = Date.now() - startedAt;
      const remainingOrbit = reduced ? 0 : Math.max(0, MIN_ORBIT_DURATION_MS - elapsed);

      const finalize = () => {
        if (!mountedRef.current) return;
        if (result.status === "verified") {
          setVerifiedNextPath(result.nextPath ?? "/workspace");
          if (reduced) {
            setPhase("verified");
            verifyingRef.current = false;
          } else {
            setPhase("converging");
            scheduleTimeout(() => {
              setPhase("verified");
              verifyingRef.current = false;
            }, CONVERGE_DURATION_MS);
          }
          return;
        }

        setErrorMessage(
          result.message ??
            "That code is invalid or has expired. Check the digits or request a new code.",
        );
        setPhase("error");
        verifyingRef.current = false;
        scheduleTimeout(() => focusBox(OTP_LENGTH - 1), 30);
      };

      if (remainingOrbit > 0) {
        scheduleTimeout(finalize, remainingOrbit);
      } else {
        finalize();
      }
    } catch {
      if (!mountedRef.current) return;
      setErrorMessage("We couldn't verify your code right now. Please try again.");
      setPhase("error");
      verifyingRef.current = false;
      scheduleTimeout(() => focusBox(OTP_LENGTH - 1), 30);
    }
  }

  function applyDigitsFrom(startIndex: number, rawValue: string) {
    if (phase === "orbit" || phase === "converging" || phase === "verified") return;

    const cleaned = rawValue.replace(/\D/g, "");
    if (phase === "error") {
      setPhase("row");
      setErrorMessage(null);
    }

    if (!cleaned) {
      const nextDigits = [...digits];
      nextDigits[startIndex] = "";
      setDigits(nextDigits);
      return;
    }

    const nextDigits = [...digits];
    const targetStart = cleaned.length >= OTP_LENGTH ? 0 : startIndex;
    const slice = cleaned.slice(0, OTP_LENGTH - targetStart);

    for (let i = 0; i < slice.length; i += 1) {
      nextDigits[targetStart + i] = slice[i] ?? "";
    }

    setDigits(nextDigits);

    const lastFilled = Math.min(OTP_LENGTH - 1, targetStart + slice.length - 1);
    const nextEmpty = nextDigits.findIndex((d, idx) => idx > lastFilled && d === "");

    if (nextDigits.every((d) => /^\d$/.test(d))) {
      void submitCode(nextDigits.join(""));
    } else if (nextEmpty !== -1) {
      focusBox(nextEmpty);
    } else if (lastFilled < OTP_LENGTH - 1) {
      focusBox(lastFilled + 1);
    }
  }

  function handleKeyDown(index: number, event: KeyboardEvent<HTMLInputElement>) {
    if (phase === "orbit" || phase === "converging" || phase === "verified") return;

    if (event.key === "Backspace") {
      event.preventDefault();
      if (phase === "error") {
        setPhase("row");
        setErrorMessage(null);
      }
      const nextDigits = [...digits];
      if (nextDigits[index]) {
        nextDigits[index] = "";
        setDigits(nextDigits);
      } else if (index > 0) {
        nextDigits[index - 1] = "";
        setDigits(nextDigits);
        focusBox(index - 1);
      }
      return;
    }

    if (event.key === "ArrowLeft" && index > 0) {
      event.preventDefault();
      focusBox(index - 1);
    } else if (event.key === "ArrowRight" && index < OTP_LENGTH - 1) {
      event.preventDefault();
      focusBox(index + 1);
    }
  }

  function handlePaste(index: number, event: ClipboardEvent<HTMLInputElement>) {
    event.preventDefault();
    const pasted = event.clipboardData.getData("text");
    applyDigitsFrom(index, pasted);
  }

  function handleCodeResent() {
    setErrorMessage(null);
    setDigits(Array<string>(OTP_LENGTH).fill(""));
    setPhase("row");
    scheduleTimeout(() => focusBox(0), 30);
  }

  const isLocked = phase === "orbit" || phase === "converging" || phase === "verified";
  const stageClass = `otp-stage is-${phase}`;

  return (
    <div className="otp-verifier">
      <div className={stageClass}>
        <div className="otp-orbit-track" aria-hidden="true">
          <span className="otp-orbit-center" />
        </div>

        <div className="otp-ring" role="group" aria-label="6-digit confirmation code">
          {digits.map((digit, index) => (
            <div key={index} className="otp-slot" style={{ "--otp-index": index } as CSSProperties}>
              <div className="otp-digit-face">
                <input
                  ref={(el) => {
                    inputRefs.current[index] = el;
                  }}
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  autoComplete={index === 0 ? "one-time-code" : "off"}
                  aria-label={`Digit ${index + 1} of ${OTP_LENGTH}`}
                  aria-invalid={phase === "error" ? "true" : undefined}
                  maxLength={OTP_LENGTH}
                  value={digit}
                  disabled={isLocked}
                  onChange={(e) => applyDigitsFrom(index, e.target.value)}
                  onKeyDown={(e) => handleKeyDown(index, e)}
                  onPaste={(e) => handlePaste(index, e)}
                  className={`otp-digit-input${digit ? " is-filled" : ""}`}
                />
              </div>
            </div>
          ))}
        </div>

        {phase === "verified" ? (
          <div className="otp-verified-badge" role="status" aria-label="Email verified">
            <svg
              className="otp-verified-check"
              width="32"
              height="32"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M5 13l4.5 4.5L19 7" />
            </svg>
          </div>
        ) : null}
      </div>

      {phase === "orbit" || phase === "converging" ? (
        <p className="otp-status-note" aria-live="polite">
          {phase === "converging" ? "Verified…" : "Verifying code…"}
        </p>
      ) : null}

      {phase === "verified" ? (
        <div className="otp-verified-panel" role="status">
          <p className="otp-verified-heading">Email verified</p>
          <p className="helper-note">
            Your email address is confirmed. Continue to your ReceiptIQ workspace.
          </p>
          <a
            ref={continueRef}
            href={verifiedNextPath}
            className="button button-primary button-full"
          >
            Continue
          </a>
        </div>
      ) : (
        <>
          {errorMessage ? (
            <div className="form-error otp-alert" role="alert">
              <CircleAlertIcon size={17} aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          ) : null}

          <div className="otp-resend-row">
            <ResendConfirmation
              email={email}
              next={next}
              label="Resend code"
              cooldownSeconds={RESEND_COOLDOWN_SECONDS}
              disabled={phase === "orbit"}
              onSent={handleCodeResent}
            />
          </div>
        </>
      )}
    </div>
  );
}
