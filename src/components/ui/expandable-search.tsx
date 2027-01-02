"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { SearchIcon, XIcon } from "@/components/icons";
import styles from "./expandable-search.module.css";

export function ExpandableSearch({
  id,
  label,
  placeholder,
  value,
  onChange,
  onClear,
}: {
  id: string;
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  onClear: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [instant, setInstant] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const focusRequested = useRef(false);
  const focusReturn = useRef(false);
  const expanded = open || value.length > 0;
  useLayoutEffect(() => {
    if (expanded && focusRequested.current) {
      input.current?.focus();
      focusRequested.current = false;
    }
    if (!expanded && focusReturn.current) {
      trigger.current?.focus();
      focusReturn.current = false;
    }
  }, [expanded]);
  return (
    <div
      className={styles.search}
      data-expanded={expanded}
      data-instant={instant}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget) && !value) {
          setInstant(true);
          setOpen(false);
        }
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          if (!value) {
            focusReturn.current = true;
            setInstant(true);
            setOpen(false);
          }
        }
      }}
    >
      <button
        ref={trigger}
        type="button"
        className={`button button-secondary ${styles.trigger}`}
        aria-label={label}
        aria-expanded={expanded}
        aria-controls={`${id}-field`}
        onClick={(event) => {
          focusRequested.current = true;
          setInstant(event.detail === 0);
          setOpen(true);
        }}
      >
        <SearchIcon size={17} aria-hidden="true" /> Search
      </button>
      <div id={`${id}-field`} className={`search-field ${styles.field}`}>
        <SearchIcon size={17} aria-hidden="true" />
        <label className="sr-only" htmlFor={id}>
          {label}
        </label>
        <input
          ref={input}
          id={id}
          type="search"
          className="text-input search-input"
          placeholder={placeholder}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          autoComplete="off"
          onFocus={() => setOpen(true)}
        />
        {value ? (
          <button
            type="button"
            className="search-clear"
            aria-label="Clear search"
            onClick={() => {
              onClear();
              input.current?.focus();
            }}
          >
            <XIcon size={15} />
          </button>
        ) : null}
      </div>
    </div>
  );
}
