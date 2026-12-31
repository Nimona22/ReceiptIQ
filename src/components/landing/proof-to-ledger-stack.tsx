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

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;

    const motion = window.matchMedia(
      "(prefers-reduced-motion: no-preference) and (hover: hover) and (pointer: fine)",
    );
    let frame: number | null = null;
    let x = 0;
    let y = 0;

    const resetTilt = () => {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
      stage.style.removeProperty("--proof-tilt-x");
      stage.style.removeProperty("--proof-tilt-y");
    };

    const trackPointer = (event: PointerEvent) => {
      if (!motion.matches || event.pointerType === "touch") return;
      x = event.clientX;
      y = event.clientY;
      if (frame !== null) return;

      frame = requestAnimationFrame(() => {
        frame = null;
        const bounds = stage.getBoundingClientRect();
        const horizontal = (x - bounds.left) / bounds.width - 0.5;
        const vertical = (y - bounds.top) / bounds.height - 0.5;
        stage.style.setProperty("--proof-tilt-x", `${-vertical * 8}deg`);
        stage.style.setProperty("--proof-tilt-y", `${horizontal * 10}deg`);
      });
    };

    motion.addEventListener("change", resetTilt);
    stage.addEventListener("pointermove", trackPointer);
    stage.addEventListener("pointerleave", resetTilt);
    stage.addEventListener("pointercancel", resetTilt);
    return () => {
      resetTilt();
      motion.removeEventListener("change", resetTilt);
      stage.removeEventListener("pointermove", trackPointer);
      stage.removeEventListener("pointerleave", resetTilt);
      stage.removeEventListener("pointercancel", resetTilt);
    };
  }, []);

  return (
    <figure className="proof-experience" aria-label="Example payment from request to ledger">
      <div className="proof-stage" ref={stageRef}>
        <div className="proof-plane">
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
