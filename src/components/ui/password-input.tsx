"use client";

import { useState } from "react";
import { EyeIcon, EyeOffIcon } from "@/components/icons";
import styles from "./password-input.module.css";

type PasswordInputProps = {
  id: string;
  name: string;
  autoComplete: string;
  placeholder?: string;
  required?: boolean;
  minLength?: number;
  maxLength?: number;
  describedBy?: string;
};

/** Password field with an accessible show/hide toggle. Paste is never blocked. */
export function PasswordInput({
  id,
  name,
  autoComplete,
  placeholder,
  required,
  minLength,
  maxLength,
  describedBy,
}: PasswordInputProps) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="password-field">
      <input
        id={id}
        name={name}
        type={visible ? "text" : "password"}
        autoComplete={autoComplete}
        required={required}
        minLength={minLength}
        maxLength={maxLength}
        className="text-input password-input"
        placeholder={placeholder}
        aria-describedby={describedBy}
      />
      <button
        type="button"
        className={`password-toggle ${styles.toggle}`}
        onClick={() => setVisible((current) => !current)}
        aria-label={visible ? "Hide password" : "Show password"}
        aria-pressed={visible}
      >
        <span className={styles.icon} aria-hidden="true">
          {visible ? <EyeOffIcon size={17} /> : <EyeIcon size={17} />}
        </span>
      </button>
    </div>
  );
}
