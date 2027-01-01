"use client";

import { useEffect, useRef, useState } from "react";
import { BrandMark, Engraving } from "@/components/brand";
import { CheckIcon, ListChecksIcon, LockIcon, ReceiptTextIcon, SendIcon } from "@/components/icons";
import { StatusBadge } from "@/components/status-badge";

const steps = [
  {
    id: "request",
    label: "Request",
    description: "Share the link to request ETB 1,250.00. Your ledger stays unchanged.",
    icon: SendIcon,
  },
  {
    id: "evidence",
    label: "Evidence",
    description: "The reference and private receipt stay pending until you review them.",
    icon: ReceiptTextIcon,
  },
  {
    id: "ledger",
    label: "Ledger",
    description: "Your manual confirmation records income and creates an audit entry.",
    icon: ListChecksIcon,
  },
] as const;

// Pointer tilt stays restrained, and easing toward it is frame-rate independent.
const MAX_TILT_X_DEG = 8;
const MAX_TILT_Y_DEG = 10;
const TILT_SMOOTHING_MS = 70;
const TILT_SETTLE_DEG = 0.015;
const MAX_FRAME_DELTA_MS = 64;

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

// A guilloché imprint on the ledger slip, using the same mark as the header.
function LedgerImprint() {
  return (
    <span className="proof-imprint" aria-hidden="true">
      <svg viewBox="-50 -50 100 100" fill="none" stroke="currentColor" strokeWidth="0.6">
        {Array.from({ length: 36 }, (_, i) => (
          <ellipse key={i} rx="47" ry="28" transform={`rotate(${i * 5})`} />
        ))}
        <circle r="25" />
      </svg>
      <BrandMark size={29} />
    </span>
  );
}

export function ProofToLedgerStack() {
  const [activeStep, setActiveStep] = useState<(typeof steps)[number]>(steps[2]);
  const stageRef = useRef<HTMLDivElement>(null);
  const planeRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const stage = stageRef.current;
    const plane = planeRef.current;
    if (!stage || !plane) return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)");

    let frame: number | null = null;
    let bounds: DOMRect | null = null;
    let heroActive = true;
    let targetX = 0;
    let targetY = 0;
    let tiltX = 0;
    let tiltY = 0;
    let lastFrameTime = 0;

    const canTilt = () => !reducedMotion.matches && finePointer.matches;

    const cancelFrame = () => {
      if (frame !== null) {
        cancelAnimationFrame(frame);
        frame = null;
      }
    };

    const applyTilt = () => {
      if (tiltX === 0 && tiltY === 0) {
        plane.style.removeProperty("transform");
        return;
      }
      // Keep the responsive resting angles in CSS; only the pointer offset is inline.
      plane.style.transform = `rotateX(calc(var(--proof-rest-x) + ${tiltX.toFixed(3)}deg)) rotateY(calc(var(--proof-rest-y) + ${tiltY.toFixed(3)}deg)) rotateZ(var(--proof-rest-z))`;
    };

    const resetTilt = () => {
      cancelFrame();
      targetX = 0;
      targetY = 0;
      tiltX = 0;
      tiltY = 0;
      plane.style.removeProperty("transform");
      bounds = null;
    };

    const step = (now: number) => {
      frame = null;
      if (!canTilt() || document.hidden || !heroActive) {
        resetTilt();
        return;
      }

      const elapsed = clamp(now - lastFrameTime, 0, MAX_FRAME_DELTA_MS);
      lastFrameTime = now;
      const blend = 1 - Math.exp(-elapsed / TILT_SMOOTHING_MS);
      tiltX += (targetX - tiltX) * blend;
      tiltY += (targetY - tiltY) * blend;

      const settled =
        Math.abs(targetX - tiltX) <= TILT_SETTLE_DEG &&
        Math.abs(targetY - tiltY) <= TILT_SETTLE_DEG;
      if (settled) {
        tiltX = targetX;
        tiltY = targetY;
        applyTilt();
        return;
      }

      applyTilt();
      frame = requestAnimationFrame(step);
    };

    const retarget = (nextX: number, nextY: number) => {
      targetX = nextX;
      targetY = nextY;
      if (frame !== null || (nextX === tiltX && nextY === tiltY)) return;
      lastFrameTime = performance.now();
      frame = requestAnimationFrame(step);
    };

    const readBounds = () => {
      bounds ??= stage.getBoundingClientRect();
      return bounds;
    };

    const handlePointerEnter = (event: PointerEvent) => {
      if (event.pointerType === "touch" || !canTilt()) return;
      bounds = stage.getBoundingClientRect();
    };

    const handlePointerMove = (event: PointerEvent) => {
      if (!canTilt() || event.pointerType === "touch" || document.hidden || !heroActive) return;
      const rect = readBounds();
      if (rect.width === 0 || rect.height === 0) return;

      const horizontal = clamp((event.clientX - rect.left) / rect.width - 0.5, -0.5, 0.5);
      const vertical = clamp((event.clientY - rect.top) / rect.height - 0.5, -0.5, 0.5);
      retarget(-vertical * MAX_TILT_X_DEG, horizontal * MAX_TILT_Y_DEG);
    };

    const handlePointerRelease = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      if (canTilt()) retarget(0, 0);
      else resetTilt();
    };

    const handleMotionPreferenceChange = () => {
      bounds = null;
      if (!canTilt()) resetTilt();
    };

    const handleScroll = () => {
      bounds = null;
    };

    const handleVisibilityChange = () => {
      if (document.hidden) resetTilt();
    };

    const resizeObserver = new ResizeObserver(() => {
      bounds = null;
    });
    resizeObserver.observe(stage);

    const intersectionObserver = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.target !== stage) continue;
        heroActive = entry.isIntersecting;
        if (!heroActive) resetTilt();
      }
    });
    intersectionObserver.observe(stage);

    reducedMotion.addEventListener("change", handleMotionPreferenceChange);
    finePointer.addEventListener("change", handleMotionPreferenceChange);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("scroll", handleScroll, { passive: true });
    stage.addEventListener("pointerenter", handlePointerEnter);
    stage.addEventListener("pointermove", handlePointerMove, { passive: true });
    stage.addEventListener("pointerleave", handlePointerRelease);
    stage.addEventListener("pointercancel", handlePointerRelease);

    return () => {
      resetTilt();
      resizeObserver.disconnect();
      intersectionObserver.disconnect();
      reducedMotion.removeEventListener("change", handleMotionPreferenceChange);
      finePointer.removeEventListener("change", handleMotionPreferenceChange);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("scroll", handleScroll);
      stage.removeEventListener("pointerenter", handlePointerEnter);
      stage.removeEventListener("pointermove", handlePointerMove);
      stage.removeEventListener("pointerleave", handlePointerRelease);
      stage.removeEventListener("pointercancel", handlePointerRelease);
    };
  }, []);

  return (
    <figure className="proof-experience" aria-label="Example payment from request to ledger">
      <div className="proof-stage" ref={stageRef}>
        <div className="proof-plane" ref={planeRef}>
          <div className="proof-depth">
            <div
              id="proof-request"
              className="proof-layer proof-voucher voucher-fold"
              data-active={activeStep.id === "request"}
            >
              <Engraving />
              <div className="proof-card-heading">
                <BrandMark size={24} /> Payment request
                <span className="proof-example">Example</span>
              </div>
              <p className="proof-amount">
                <span>ETB</span> 1,250.00
              </p>
              <p className="proof-request-link">
                <SendIcon size={15} /> /pay/[code]
              </p>
            </div>

            <div
              id="proof-evidence"
              className="proof-layer proof-evidence"
              data-active={activeStep.id === "evidence"}
            >
              <div className="proof-card-heading">
                <ReceiptTextIcon size={21} /> Customer submission
              </div>
              <div className="proof-evidence-row">
                <StatusBadge status="pending_review" />
                <span className="proof-private">
                  <LockIcon size={14} /> Private upload
                </span>
              </div>
              <p className="proof-reference">
                Reference <span className="reference-value">•••• •••• 0482</span>
              </p>
            </div>

            <div
              id="proof-ledger"
              className="proof-layer proof-ledger"
              data-active={activeStep.id === "ledger"}
            >
              <div className="proof-card-heading">
                <ListChecksIcon size={22} /> Merchant ledger
              </div>
              <StatusBadge status="manually_confirmed" />
              <p className="proof-amount">
                <span>ETB</span> 1,250.00
              </p>
              <LedgerImprint />
              <div className="proof-tear">
                <span>
                  <CheckIcon size={15} /> Audit entry recorded
                </span>
                <span>SQL total</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="proof-controls" role="group" aria-label="Explore the payment workflow">
        {steps.map((step) => (
          <button
            key={step.id}
            type="button"
            aria-pressed={activeStep.id === step.id}
            aria-controls={`proof-${step.id} proof-explanation`}
            onClick={() => setActiveStep(step)}
          >
            <step.icon size={16} />
            <span>{step.label}</span>
          </button>
        ))}
      </div>
      <figcaption
        id="proof-explanation"
        className="proof-explanation"
        aria-live="polite"
        aria-atomic="true"
      >
        {activeStep.description}
      </figcaption>
    </figure>
  );
}
