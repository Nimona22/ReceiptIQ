"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Brand } from "@/components/brand";
import { ArrowRightIcon, ChevronLeftIcon, ChevronRightIcon, UserIcon } from "@/components/icons";
import {
  clampValue,
  formatJourneyMoney,
  formatJourneyWholeEtb,
  formatRecordDetail,
  JOURNEY_CHAPTERS,
  JOURNEY_RECORDS,
  JOURNEY_TOTAL_MINOR,
  lerpValue,
} from "./journey-data";
import type { JourneyController, JourneyDebugState, JourneyRendererMode } from "./journey-scene";
import styles from "./journey-experience.module.css";

declare global {
  interface Window {
    __receiptJourney?: {
      readonly state: JourneyDebugState | null;
      readonly loaded: boolean;
    };
  }
}

export function JourneyExperience() {
  const rootRef = useRef<HTMLElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<HTMLDivElement>(null);
  const progressRef = useRef<HTMLDivElement>(null);
  const verifyCopyRef = useRef<HTMLDivElement>(null);
  const organizeCopyRef = useRef<HTMLDivElement>(null);
  const understandCopyRef = useRef<HTMLDivElement>(null);
  const controllerRef = useRef<JourneyController | null>(null);
  const pendingChapterRef = useRef<0 | 1 | 2>(0);

  const [shouldLoadRuntime, setShouldLoadRuntime] = useState(false);
  const [readyMode, setReadyMode] = useState<"idle" | "loading" | "ready" | "fallback">("idle");
  const [rendererMode, setRendererMode] = useState<JourneyRendererMode>("idle");
  const [activeChapter, setActiveChapter] = useState<0 | 1 | 2>(0);
  const [reviewed, setReviewed] = useState(false);
  const [fanOpen, setFanOpen] = useState(false);
  const [selectedRecord, setSelectedRecord] = useState<0 | 1 | 2>(0);

  // Initialize the 3D footer preview well before it enters the viewport so there is no pop-in.
  useEffect(() => {
    const root = rootRef.current;
    if (!root || shouldLoadRuntime) return;

    Object.defineProperty(window, "__receiptJourney", {
      configurable: true,
      value: {
        get state() {
          return controllerRef.current?.getDebugState() ?? null;
        },
        get loaded() {
          return false;
        },
      },
    });

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setShouldLoadRuntime(true);
          observer.disconnect();
        }
      },
      { rootMargin: "600px 0px" },
    );
    observer.observe(root);

    return () => {
      observer.disconnect();
      if ("__receiptJourney" in window && !controllerRef.current) {
        delete window.__receiptJourney;
      }
    };
  }, [shouldLoadRuntime]);

  // Smooth scroll-up reveal (translateY + opacity) driven by IntersectionObserver + rAF lerp.
  useEffect(() => {
    const root = rootRef.current;
    const card = cardRef.current;
    if (!root || !card) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let rafId: number | null = null;
    let inView = false;
    let current = 1;
    let target = 1;

    const applyReveal = (value: number) => {
      const translateY = (1 - value) * 28;
      const opacity = 0.25 + value * 0.75;
      card.style.transform = `translate3d(0, ${translateY.toFixed(2)}px, 0)`;
      card.style.opacity = opacity.toFixed(3);
    };

    const computeTarget = (): number => {
      if (reduced.matches) return 1;
      const rect = root.getBoundingClientRect();
      const vh = window.innerHeight || 1;
      // Smoothly glide from 0 -> 1 as the footer rises from the bottom edge of the viewport.
      const entered = vh - rect.top;
      const distance = Math.max(180, Math.min(340, vh * 0.42));
      return clampValue(entered / distance, 0, 1);
    };

    const step = () => {
      rafId = null;
      if (reduced.matches) {
        card.style.removeProperty("transform");
        card.style.removeProperty("opacity");
        current = 1;
        target = 1;
        return;
      }
      current = lerpValue(current, target, 0.16);
      if (Math.abs(target - current) < 0.002) {
        current = target;
      }
      applyReveal(current);
      if (Math.abs(target - current) >= 0.002) {
        rafId = window.requestAnimationFrame(step);
      }
    };

    const schedule = () => {
      target = computeTarget();
      if (reduced.matches) {
        card.style.removeProperty("transform");
        card.style.removeProperty("opacity");
        return;
      }
      if (rafId === null) {
        rafId = window.requestAnimationFrame(step);
      }
    };

    // Set initial reveal state cleanly without jumping if already in view.
    if (reduced.matches) {
      card.style.removeProperty("transform");
      card.style.removeProperty("opacity");
    } else {
      const initial = computeTarget();
      current = initial;
      target = initial;
      applyReveal(initial);
    }

    const observer = new IntersectionObserver(
      (entries) => {
        inView = entries[0]?.isIntersecting ?? false;
        if (inView) {
          schedule();
        }
      },
      { rootMargin: "160px 0px" },
    );
    observer.observe(root);

    const onScrollOrResize = () => {
      if (inView || !reduced.matches) {
        schedule();
      }
    };

    const onMotionChange = () => {
      if (reduced.matches) {
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }
        card.style.removeProperty("transform");
        card.style.removeProperty("opacity");
      } else {
        schedule();
      }
    };

    window.addEventListener("scroll", onScrollOrResize, { passive: true });
    window.addEventListener("resize", onScrollOrResize, { passive: true });
    reduced.addEventListener("change", onMotionChange);

    return () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      observer.disconnect();
      window.removeEventListener("scroll", onScrollOrResize);
      window.removeEventListener("resize", onScrollOrResize);
      reduced.removeEventListener("change", onMotionChange);
      card.style.removeProperty("transform");
      card.style.removeProperty("opacity");
    };
  }, []);

  useEffect(() => {
    if (!shouldLoadRuntime) return;

    const root = rootRef.current;
    const world = worldRef.current;
    const verifyCopy = verifyCopyRef.current;
    const organizeCopy = organizeCopyRef.current;
    const understandCopy = understandCopyRef.current;

    if (!root || !world || !verifyCopy || !organizeCopy || !understandCopy) {
      return;
    }

    let cancelled = false;
    let mountedController: JourneyController | null = null;
    setReadyMode("loading");
    setRendererMode("loading");

    void import("./journey-scene")
      .then(({ mountJourneyScene }) => {
        if (cancelled) return;

        mountedController = mountJourneyScene(
          {
            root,
            world,
            progressLine: progressRef.current,
            copies: [verifyCopy, organizeCopy, understandCopy],
          },
          {
            onReadyModeChange: (mode) => {
              if (!cancelled) setReadyMode(mode);
            },
            onRendererModeChange: (mode) => {
              if (!cancelled) setRendererMode(mode);
            },
            onActiveChapterChange: (index) => {
              if (!cancelled) setActiveChapter(index);
            },
            onReviewedChange: (value) => {
              if (!cancelled) setReviewed(value);
            },
            onFanChange: (value) => {
              if (!cancelled) setFanOpen(value);
            },
            onSelectedRecordChange: (index) => {
              if (!cancelled) setSelectedRecord(index);
            },
          },
          pendingChapterRef.current,
        );
        controllerRef.current = mountedController;

        Object.defineProperty(window, "__receiptJourney", {
          configurable: true,
          value: {
            get state() {
              return mountedController?.getDebugState() ?? null;
            },
            get loaded() {
              return true;
            },
          },
        });
      })
      .catch(() => {
        if (!cancelled) {
          setReadyMode("fallback");
          setRendererMode("unavailable");
          root.dataset.journeyReady = "fallback";
          world.dataset.renderer = "unavailable";
        }
      });

    return () => {
      cancelled = true;
      mountedController?.dispose();
      mountedController = null;
      controllerRef.current = null;
      if ("__receiptJourney" in window) {
        delete window.__receiptJourney;
      }
    };
  }, [shouldLoadRuntime]);

  const currentChapter = JOURNEY_CHAPTERS[activeChapter];
  const currentRecord = JOURNEY_RECORDS[selectedRecord];
  const controlsDisabled = readyMode !== "ready";

  const handleChapterClick = (index: 0 | 1 | 2, detail: number) => {
    pendingChapterRef.current = index;
    if (!shouldLoadRuntime) {
      setShouldLoadRuntime(true);
      setActiveChapter(index);
      return;
    }
    const controller = controllerRef.current;
    if (controller && readyMode === "ready") {
      controller.goToChapter(index, detail === 0);
      return;
    }
    setActiveChapter(index);
  };

  const handleFollowReceipt = () => {
    handleChapterClick(1, 1);
  };

  const handleRecordSelect = (index: 0 | 1 | 2) => {
    setSelectedRecord(index);
    controllerRef.current?.selectRecord(index);
  };

  return (
    <footer
      ref={rootRef}
      id="receipt-journey"
      className={styles.journeyRoot}
      data-journey-stage="true"
      data-journey-deferred={shouldLoadRuntime ? "false" : "true"}
      aria-labelledby="receipt-journey-title"
    >
      <h2 id="receipt-journey-title" className="sr-only">
        Receipt, archive, and ledger journey
      </h2>

      <div className={styles.footerShell}>
        <div ref={cardRef} className={styles.footerCard}>
          <div className={styles.storyTrack} aria-hidden="true">
            <div ref={progressRef} className={styles.storyProgress} />
          </div>

          <div className={styles.stageMain}>
            <div className={styles.chaptersLayer}>
              <div
                ref={verifyCopyRef}
                className={styles.chapterCopy}
                id="journey-verify"
                data-active={activeChapter === 0 ? "true" : "false"}
                aria-labelledby="journey-verify-title"
              >
                <p className={styles.chapterIndex}>Verify — the review table</p>
                <h3 id="journey-verify-title" className={styles.chapterHeading}>
                  <span>Inspect the</span> <span>receipt first.</span>
                </h3>
                <p className={styles.description}>
                  Follow one submitted reference from the review table. Stamp an illustrative manual
                  decision and see how human confirmation stays visibly distinct.
                </p>
                <div className={styles.actionRow}>
                  <button
                    className={styles.action}
                    type="button"
                    disabled={controlsDisabled}
                    onClick={() => controllerRef.current?.triggerReview()}
                  >
                    <span>{reviewed ? "Manually confirmed" : "Review the example"}</span>
                    <UserIcon size={17} />
                  </button>
                  <button
                    className={styles.quietAction}
                    type="button"
                    onClick={handleFollowReceipt}
                  >
                    Follow the receipt
                  </button>
                </div>
                <p className={styles.note} aria-live="polite">
                  <UserIcon size={14} />
                  <span>
                    {reviewed
                      ? "An illustrative merchant decision. No payment or financial record was changed."
                      : "An illustrative merchant review. A receipt alone never confirms payment."}
                  </span>
                </p>
              </div>

              <div
                ref={organizeCopyRef}
                className={styles.chapterCopy}
                id="journey-organize"
                data-active={activeChapter === 1 ? "true" : "false"}
                aria-labelledby="journey-organize-title"
              >
                <p className={styles.chapterIndex}>Organize — the living archive</p>
                <h3 id="journey-organize-title" className={styles.chapterHeading}>
                  <span>File the</span> <span>whole trail.</span>
                </h3>
                <p className={styles.description}>
                  The same receipt travels into the hinged archive beside its request and review
                  history. Open the stack to inspect all three linked examples.
                </p>
                <button
                  className={styles.action}
                  type="button"
                  aria-pressed={fanOpen}
                  disabled={controlsDisabled}
                  onClick={() => controllerRef.current?.toggleFan()}
                >
                  <span>{fanOpen ? "Return the records" : "Open the archive"}</span>
                  <ChevronRightIcon size={17} />
                </button>
                <div className={styles.chapterCount}>
                  <strong>{JOURNEY_RECORDS.length}</strong>
                  <span>fictional records, connected</span>
                </div>
                <p className={styles.note}>
                  <UserIcon size={14} />
                  <span>
                    Each example keeps its reference and review history. Nothing in this
                    illustration is saved.
                  </span>
                </p>
              </div>

              <div
                ref={understandCopyRef}
                className={styles.chapterCopy}
                id="journey-understand"
                data-active={activeChapter === 2 ? "true" : "false"}
                aria-labelledby="journey-understand-title"
              >
                <p className={styles.chapterIndex}>Understand — the unfolding ledger</p>
                <h3 id="journey-understand-title" className={styles.chapterHeading}>
                  <span>Watch the ledger</span> <span>add up.</span>
                </h3>
                <p className={styles.description}>
                  Open the bound ledger to see how each manually confirmed record contributes to the
                  deterministic ETB total.
                </p>
                <p className={styles.income}>
                  <small>ETB</small>
                  <span id="journey-income-total">{formatJourneyMoney(JOURNEY_TOTAL_MINOR)}</span>
                </p>
                <p className={styles.incomeCaption}>
                  Three fictional, manually confirmed examples.
                </p>
                <div
                  className={styles.recordPicks}
                  role="group"
                  aria-label="Inspect an example contribution"
                >
                  {JOURNEY_RECORDS.map((record) => {
                    const idx = record.id as 0 | 1 | 2;
                    return (
                      <button
                        key={record.reference}
                        type="button"
                        data-record={idx}
                        aria-pressed={selectedRecord === idx}
                        onClick={() => handleRecordSelect(idx)}
                      >
                        {formatJourneyWholeEtb(record.amountMinor)}
                      </button>
                    );
                  })}
                </div>
                <p className={styles.recordDetail} id="journey-record-detail" aria-live="polite">
                  {formatRecordDetail(currentRecord)}
                </p>
              </div>
            </div>

            <div
              ref={worldRef}
              className={styles.world}
              data-renderer={rendererMode}
              role="group"
              aria-label="Interactive 3D receipt, archive, and ledger illustration"
            >
              <div className={styles.worldLabel}>
                <span>{currentChapter.sceneLabel}</span>
                <span className={styles.worldBadge}>Fictional illustration</span>
              </div>
              <div className={styles.worldHint}>
                <ChevronLeftIcon size={15} />
                <span>Drag gently to turn the objects</span>
              </div>
              <div className={styles.fallback}>
                The 3D illustration is unavailable in this browser. You can still follow the three
                chapters, inspect the fictional example records here, or sign in to your merchant
                workspace.
              </div>
            </div>
          </div>

          <div className={styles.closingDock}>
            <nav className={styles.chapterNav} aria-label="Explore the three journey chapters">
              <div className={styles.chapterTabs}>
                {JOURNEY_CHAPTERS.map((chapter) => (
                  <button
                    key={chapter.id}
                    type="button"
                    data-chapter={chapter.index}
                    aria-controls={`journey-${chapter.id}`}
                    aria-pressed={activeChapter === chapter.index}
                    onClick={(event) => handleChapterClick(chapter.index, event.detail)}
                  >
                    <span className={styles.chapterTabIndex}>{chapter.numberLabel}</span>
                    {chapter.tabLabel}
                  </button>
                ))}
              </div>
              <div className={styles.turnControls} role="group" aria-label="Turn the 3D objects">
                <button
                  type="button"
                  aria-label="Turn objects left"
                  disabled={controlsDisabled}
                  onClick={() => controllerRef.current?.turnBy(-0.22)}
                >
                  <ChevronLeftIcon size={17} />
                </button>
                <button
                  type="button"
                  aria-label="Turn objects right"
                  disabled={controlsDisabled}
                  onClick={() => controllerRef.current?.turnBy(0.22)}
                >
                  <ChevronRightIcon size={17} />
                </button>
              </div>
            </nav>

            <div
              className={styles.closingBand}
              data-settled={activeChapter === 2 ? "true" : "false"}
              aria-labelledby="closing-cta-title"
            >
              <div className={styles.closingCopy}>
                <h2 id="closing-cta-title" className={styles.closingTitle}>
                  Start your merchant ledger
                </h2>
                <p className={styles.closingSubtitle}>
                  Share ETB payment requests, review submitted references, and keep deterministic
                  totals in PostgreSQL.
                </p>
              </div>
              <div className={styles.closingActions}>
                <Link className={styles.closingPrimary} href="/sign-up">
                  <span>Start workspace</span>
                  <ArrowRightIcon size={16} />
                </Link>
                <Link className={styles.closingSecondary} href="/sign-in">
                  Sign in
                </Link>
              </div>
            </div>

            <div className={styles.footerBar}>
              <Brand tone="light" size={24} />
              <a className={styles.backToTop} href="#main-content">
                Back to top
              </a>
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
}
