"use client";

import type { ButtonHTMLAttributes, ReactNode } from "react";
import styles from "./progress-button.module.css";

type ProgressButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  pending: boolean;
  pendingLabel: string;
  /** All real stage labels reserve their natural footprint, without duplicated controls. */
  stageLabels?: readonly string[];
  children: ReactNode;
};

export function ProgressButton({
  pending,
  pendingLabel,
  stageLabels = [pendingLabel],
  children,
  className = "",
  disabled,
  ...props
}: ProgressButtonProps) {
  return (
    <>
      <button
        {...props}
        disabled={disabled || pending}
        aria-busy={pending}
        className={`${className} ${styles.button}`}
        data-pending={pending}
      >
        <span className={styles.track} aria-hidden="true">
          <span />
        </span>
        <span className={styles.labels}>
          <span className={styles.reserve} aria-hidden="true">
            {children}
          </span>
          {stageLabels.map((label) => (
            <span className={styles.reserve} aria-hidden="true" key={label}>
              {label}
            </span>
          ))}
          <span className={styles.current}>{pending ? pendingLabel : children}</span>
        </span>
      </button>
      <span className="sr-only" role="status" aria-atomic="true">
        {pending ? pendingLabel : ""}
      </span>
    </>
  );
}
