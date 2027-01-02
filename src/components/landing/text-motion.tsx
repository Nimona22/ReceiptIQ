"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";
import styles from "./text-motion.module.css";

type MotionRoot = HTMLDivElement & { stopTextMotion?: () => void };

// Self-contained: run while parsing the server HTML, before hydration. If the
// text has already painted or fonts are late, leave it readable and static.
function startHeroTextMotion(root: MotionRoot): (() => void) | undefined {
  const heading = root.querySelector("h1");
  const paragraph = root.querySelector("p");
  const layer = root.querySelector<HTMLElement>("[data-text-layer]");
  if (!heading || !paragraph || !layer) return;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const style = getComputedStyle(heading);
  const bounds = heading.getBoundingClientRect();
  if (
    reduced.matches ||
    document.hidden ||
    performance
      .getEntriesByType("paint")
      .some((entry) => entry.name === "first-contentful-paint") ||
    bounds.top >= innerHeight ||
    bounds.bottom <= 0 ||
    typeof heading.animate !== "function"
  )
    return;

  // Measuring can start a cached font load. Retry only if it resolves before
  // first paint; the source stays visible throughout and is never held for fonts.
  if (document.fonts.status !== "loaded") {
    let cancelled = false;
    let frame = 0;
    const cancel = () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      delete root.stopTextMotion;
    };
    root.stopTextMotion = cancel;
    void document.fonts.ready.then(() => {
      if (cancelled) return;
      // Give pending paint entries a chance to arrive before deciding whether
      // the fallback font has already been presented to the visitor.
      frame = requestAnimationFrame(() => {
        if (cancelled) return;
        delete root.stopTextMotion;
        startHeroTextMotion(root);
      });
    });
    return cancel;
  }

  const animations: Animation[] = [];
  const shadow = layer.shadowRoot ?? layer.attachShadow({ mode: "open" });
  let observer: ResizeObserver | undefined;
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    observer?.disconnect();
    window.removeEventListener("resize", stop);
    window.removeEventListener("scroll", stop);
    window.removeEventListener("pagehide", stop);
    document.removeEventListener("visibilitychange", stop);
    reduced.removeEventListener("change", stop);
    document.fonts.removeEventListener("loading", stop);
    animations.forEach((animation) => animation.cancel());
    shadow.replaceChildren();
    delete root.stopTextMotion;
  };
  try {
    const text = heading.firstChild;
    if (!(text instanceof Text)) return;
    const content = text.data;
    const lines: Array<{ top: number; start: number; end: number }> = [];
    const range = document.createRange();
    for (const word of content.matchAll(/\S+/g)) {
      range.setStart(text, word.index);
      range.setEnd(text, word.index + word[0].length);
      const top = range.getBoundingClientRect().top;
      const previous = lines.at(-1);
      if (previous && Math.abs(previous.top - top) < 1) previous.end = word.index + word[0].length;
      else lines.push({ top, start: word.index, end: word.index + word[0].length });
    }
    if (!lines.length) return;

    // Decorative shadow content leaves React's natural text, wrapping, copying,
    // and single accessible heading untouched. The host is inert/aria-hidden.
    const overlay = document.createElement("span");
    Object.assign(overlay.style, {
      position: "fixed",
      left: bounds.left + "px",
      top: bounds.top + "px",
      width: bounds.width + "px",
      pointerEvents: "none",
      userSelect: "none",
    });
    for (const property of [
      "font-family",
      "font-size",
      "font-weight",
      "font-style",
      "font-stretch",
      "font-variation-settings",
      "font-feature-settings",
      "font-kerning",
      "font-optical-sizing",
      "letter-spacing",
      "word-spacing",
      "line-height",
      "text-align",
      "text-transform",
      "color",
      "direction",
    ])
      overlay.style.setProperty(property, style.getPropertyValue(property));
    shadow.append(overlay);
    const lineHeight = parseFloat(style.lineHeight);
    const bleed = parseFloat(style.fontSize) * 0.16;
    const easing = style.getPropertyValue("--hero-ease-out").trim();
    const duration = 550 + Math.min((lines.length - 1) * 70, 140);
    lines.forEach((line, index) => {
      const mask = document.createElement("span");
      Object.assign(mask.style, {
        position: "absolute",
        overflow: "clip",
        left: -bleed + "px",
        top: index * lineHeight - bleed + "px",
        width: bounds.width + bleed * 2 + "px",
        height: lineHeight + bleed * 2 + "px",
      });
      const moving = document.createElement("span");
      moving.textContent = content.slice(line.start, line.end);
      Object.assign(moving.style, {
        display: "block",
        position: "absolute",
        left: bleed + "px",
        top: bleed + "px",
        width: bounds.width + "px",
        whiteSpace: "pre",
      });
      mask.append(moving);
      overlay.append(mask);
      animations.push(
        moving.animate([{ transform: "translateY(130%)" }, { transform: "translateY(0)" }], {
          duration: 550,
          delay: Math.min(index * 70, 140),
          easing,
          fill: "backwards",
        }),
      );
    });
    // Native end states restore the source even if JS is busy at completion.
    animations.push(
      overlay.animate([{ opacity: 1 }, { opacity: 1, offset: 0.999 }, { opacity: 0 }], {
        duration,
        fill: "forwards",
      }),
    );
    animations.push(
      paragraph.animate(
        [
          { opacity: 0, filter: "blur(2px)" },
          { opacity: 1, filter: "blur(0px)" },
        ],
        { duration: 300, delay: 120, easing, fill: "backwards" },
      ),
    );
    animations.push(heading.animate([{ opacity: 0 }, { opacity: 0 }], { duration }));
    observer = new ResizeObserver(() => {
      const current = heading.getBoundingClientRect();
      if (current.width !== bounds.width || current.height !== bounds.height) stop();
    });
    observer.observe(heading);
    window.addEventListener("resize", stop, { once: true });
    window.addEventListener("scroll", stop, { once: true, passive: true });
    window.addEventListener("pagehide", stop, { once: true });
    document.addEventListener("visibilitychange", stop, { once: true });
    reduced.addEventListener("change", stop, { once: true });
    document.fonts.addEventListener("loading", stop, { once: true });
    root.stopTextMotion = stop;
    void Promise.all(animations.map((animation) => animation.finished)).then(stop, stop);
    return stop;
  } catch {
    stop();
  }
  return undefined;
}

export function HeroTextMotion({ children }: { children: ReactNode }) {
  const ref = useRef<MotionRoot>(null);
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    if (!root.stopTextMotion) startHeroTextMotion(root);
    return () => root.stopTextMotion?.();
  }, []);
  return (
    <div ref={ref} className={styles.root}>
      {children}
      <span className={styles.layer} data-text-layer aria-hidden="true" inert />
      {/* Server/client bundles can name this self-contained function differently.
          The parser has already executed it; keep its inert source untouched. */}
      <script
        suppressHydrationWarning
        dangerouslySetInnerHTML={{
          __html:
            ";(" + startHeroTextMotion.toString() + ")(document.currentScript.parentElement);",
        }}
      />
    </div>
  );
}
