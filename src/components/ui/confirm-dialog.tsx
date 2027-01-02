"use client";

import { type ReactNode, useEffect, useId, useRef } from "react";
import { CircleAlertIcon } from "@/components/icons";
import { HoldConfirmButton } from "./hold-confirm-button";
import styles from "./confirm-dialog.module.css";

type ConfirmDialogProps = {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: "primary" | "danger";
  busy?: boolean;
  holdToConfirm?: boolean;
  icon?: ReactNode;
  children?: ReactNode;
  onConfirm: () => void;
  onCancel: () => void;
};

/**
 * Accessible confirmation dialog built on the native <dialog> element.
 * The browser handles focus trapping, Escape, and the inert background.
 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel = "Cancel",
  tone = "primary",
  busy = false,
  holdToConfirm = false,
  icon,
  children,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      if (typeof dialog.showModal === "function") dialog.showModal();
      else dialog.setAttribute("open", "");
      const previousOverflow = document.documentElement.style.overflow;
      document.documentElement.style.overflow = "hidden";
      return () => {
        document.documentElement.style.overflow = previousOverflow;
      };
    }
    if (!open && dialog.open) dialog.close();
    return undefined;
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      className="confirm-dialog"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onCancel();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) onCancel();
      }}
    >
      <div className="dialog-body">
        <span
          className={tone === "danger" ? "dialog-icon danger" : "dialog-icon"}
          aria-hidden="true"
        >
          {icon ?? <CircleAlertIcon size={22} />}
        </span>
        <h2 id={titleId} className="dialog-title">
          {title}
        </h2>
        <p id={descriptionId} className="dialog-description">
          {description}
        </p>
        {children}
        <div className={holdToConfirm ? "dialog-actions " + styles.holdActions : "dialog-actions"}>
          <button
            type="button"
            className="button button-secondary"
            onClick={onCancel}
            disabled={busy}
            autoFocus
          >
            {cancelLabel}
          </button>
          {holdToConfirm ? (
            open ? (
              <HoldConfirmButton
                label={confirmLabel}
                className={
                  tone === "danger" ? "button button-danger-solid" : "button button-primary"
                }
                disabled={busy}
                onConfirm={onConfirm}
              />
            ) : null
          ) : (
            <button
              type="button"
              className={tone === "danger" ? "button button-danger-solid" : "button button-primary"}
              onClick={onConfirm}
              disabled={busy}
            >
              {confirmLabel}
            </button>
          )}
        </div>
      </div>
    </dialog>
  );
}
