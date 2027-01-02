"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createHoldConfirmation, HOLD_DURATION_MS } from "./hold-confirmation";
import styles from "./hold-confirm-button.module.css";

export function HoldConfirmButton({
  label,
  className,
  disabled,
  onConfirm,
}: {
  label: string;
  className: string;
  disabled: boolean;
  onConfirm: () => void;
}) {
  const descriptionId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const fillRef = useRef<HTMLSpanElement>(null);
  const animation = useRef<Animation | null>(null);
  const callback = useRef(onConfirm);
  const [holding, setHolding] = useState(false);
  const [hold] = useState(() => createHoldConfirmation(() => callback.current()));
  const pointer = useRef<number | null>(null);

  useEffect(() => {
    callback.current = onConfirm;
  }, [onConfirm]);
  useEffect(() => {
    function cancel() {
      hold.cancel();
      animation.current?.cancel();
      pointer.current = null;
      setHolding(false);
    }
    function visibility() {
      if (document.hidden) cancel();
    }
    const dialog = buttonRef.current?.closest("dialog");
    window.addEventListener("blur", cancel);
    document.addEventListener("visibilitychange", visibility);
    dialog?.addEventListener("close", cancel);
    if (disabled) cancel();
    return () => {
      hold.cancel();
      animation.current?.cancel();
      window.removeEventListener("blur", cancel);
      document.removeEventListener("visibilitychange", visibility);
      dialog?.removeEventListener("close", cancel);
    };
  }, [disabled, hold]);

  function cancel() {
    hold.cancel();
    animation.current?.cancel();
    pointer.current = null;
    setHolding(false);
  }
  function start() {
    if (disabled || !hold.start()) return;
    setHolding(true);
    animation.current?.cancel();
    animation.current = !window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? (fillRef.current?.animate([{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }], {
          duration: HOLD_DURATION_MS,
          easing: "linear",
          fill: "forwards",
        }) ?? null)
      : null;
  }

  return (
    <div className={styles.confirmation}>
      <button
        ref={buttonRef}
        type="button"
        className={`${className} ${styles.button}`}
        aria-describedby={descriptionId}
        disabled={disabled}
        onPointerDown={(event) => {
          if (event.button !== 0 || !event.isPrimary || pointer.current !== null) return;
          pointer.current = event.pointerId;
          event.currentTarget.setPointerCapture(event.pointerId);
          start();
        }}
        onPointerMove={(event) => {
          if (event.pointerId !== pointer.current) return;
          const rect = event.currentTarget.getBoundingClientRect();
          if (
            event.clientX < rect.left ||
            event.clientX > rect.right ||
            event.clientY < rect.top ||
            event.clientY > rect.bottom
          )
            cancel();
        }}
        onPointerUp={cancel}
        onPointerCancel={cancel}
        onLostPointerCapture={cancel}
        onBlur={cancel}
        onKeyDown={(event) => {
          if (event.key !== " " && event.key !== "Enter") return;
          event.preventDefault();
          if (!event.repeat) start();
        }}
        onKeyUp={(event) => {
          if (event.key === " " || event.key === "Enter") {
            event.preventDefault();
            cancel();
          }
        }}
        onClick={(event) => event.preventDefault()}
      >
        <span ref={fillRef} className={styles.fill} aria-hidden="true" />
        <span className={styles.label}>Hold to {label.toLowerCase()}</span>
      </button>
      <p id={descriptionId} className={styles.hint}>
        Hold for 2 seconds, or confirm without holding.
      </p>
      <span className="sr-only" role="status">
        {holding ? "Keep holding to confirm." : ""}
      </span>
      <button
        type="button"
        className="text-button"
        disabled={disabled}
        onClick={() => {
          cancel();
          hold.complete();
        }}
      >
        {label} without holding
      </button>
    </div>
  );
}
