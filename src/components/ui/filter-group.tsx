"use client";

import { useLayoutEffect, useRef } from "react";
import styles from "./filter-group.module.css";

export type FilterOption<T extends string> = { key: T; label: string; count?: number };

/** A controlled button group, not tabs. Only the decorative active layer moves. */
export function FilterGroup<T extends string>({
  label,
  options,
  value,
  onChange,
  className = "",
}: {
  label: string;
  options: ReadonlyArray<FilterOption<T>>;
  value: T | null;
  onChange: (value: T) => void;
  className?: string;
}) {
  const group = useRef<HTMLDivElement>(null);
  const active = useRef<HTMLDivElement>(null);
  const previous = useRef<{ layout: string; row: number } | null>(null);
  const pointerSelection = useRef(false);

  useLayoutEffect(() => {
    const root = group.current;
    const layer = active.current;
    if (!root || !layer) return;
    let disposed = false;
    function measure(selection = false) {
      if (!root || !layer || disposed) return;
      const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>(":scope > button"));
      const selected = buttons.find((button) => button.getAttribute("aria-pressed") === "true");
      const rect = root.getBoundingClientRect();
      const geometry = buttons.map((button) => {
        const box = button.getBoundingClientRect();
        return [box.left - rect.left, box.top - rect.top, box.width, box.height];
      });
      const layout = JSON.stringify([rect.width, rect.height, geometry]);
      if (!selection && previous.current?.layout === layout) return;
      const box = selected?.getBoundingClientRect();
      const row = box ? box.top - rect.top : -1;
      const animate =
        selection &&
        pointerSelection.current &&
        previous.current?.layout === layout &&
        previous.current.row === row;
      layer.style.transition = animate ? "" : "none";
      layer.style.clipPath = box
        ? `inset(${row}px ${rect.right - box.right}px ${rect.bottom - box.bottom}px ${box.left - rect.left}px round var(--radius-xs))`
        : "inset(50%)";
      previous.current = { layout, row };
      // Commit a snapped geometry before a later pointer selection may animate.
      if (!animate) layer.getBoundingClientRect();
      if (selection) pointerSelection.current = false;
    }
    measure(true);
    const observer = new ResizeObserver(() => measure());
    observer.observe(root);
    root.querySelectorAll(":scope > button").forEach((button) => observer.observe(button));
    const fontsLoaded = () => measure();
    void document.fonts.ready.then(fontsLoaded);
    document.fonts.addEventListener("loadingdone", fontsLoaded);
    return () => {
      disposed = true;
      observer.disconnect();
      document.fonts.removeEventListener("loadingdone", fontsLoaded);
    };
  }, [options, value]);

  function contents(option: FilterOption<T>) {
    return (
      <>
        {option.label}
        {option.count !== undefined ? (
          <span className="filter-chip-count">{option.count}</span>
        ) : null}
      </>
    );
  }

  return (
    <div
      ref={group}
      className={`filter-chips ${styles.group} ${className}`}
      role="group"
      aria-label={label}
    >
      {options.map((option) => (
        <button
          key={option.key}
          type="button"
          className={`filter-chip ${styles.option}`}
          aria-pressed={value === option.key}
          onClick={(event) => {
            pointerSelection.current = event.detail > 0;
            onChange(option.key);
          }}
        >
          {contents(option)}
        </button>
      ))}
      <div ref={active} className={`filter-chips ${styles.active}`} aria-hidden="true" inert>
        {options.map((option) => (
          <span key={option.key} className={`filter-chip ${styles.copy}`}>
            {contents(option)}
          </span>
        ))}
      </div>
    </div>
  );
}
