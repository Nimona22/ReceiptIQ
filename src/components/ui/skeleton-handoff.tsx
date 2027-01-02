"use client";

import { type ReactNode, useEffect, useState } from "react";
import styles from "./skeleton-handoff.module.css";

export function SkeletonHandoff({
  loading,
  skeleton,
  children,
  label = "Loading records…",
}: {
  loading: boolean;
  skeleton: ReactNode;
  children: ReactNode;
  label?: string;
}) {
  const [previous, setPrevious] = useState(loading);
  const [leaving, setLeaving] = useState(false);
  if (previous !== loading) {
    setPrevious(loading);
    setLeaving(!loading);
  }
  useEffect(() => {
    if (!leaving) return;
    // This only removes decorative markup. Content and focus never wait for it.
    const timeout = window.setTimeout(() => setLeaving(false), 200);
    return () => window.clearTimeout(timeout);
  }, [leaving]);
  return (
    <div className={styles.handoff} aria-busy={loading}>
      <span className="sr-only" role="status">
        {loading ? label : ""}
      </span>
      {loading ? (
        <div aria-hidden="true" inert>
          {skeleton}
        </div>
      ) : (
        <div className={leaving ? styles.resolved : undefined}>{children}</div>
      )}
      {!loading && leaving ? (
        <div className={styles.outgoing} aria-hidden="true" inert>
          {skeleton}
        </div>
      ) : null}
    </div>
  );
}
