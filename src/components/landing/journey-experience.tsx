"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowDownIcon, ChevronLeftIcon, ChevronRightIcon, UserIcon } from "@/components/icons";
import {
  formatJourneyMoney,
  formatJourneyWholeEtb,
  formatRecordDetail,
  JOURNEY_CHAPTERS,
  JOURNEY_RECORDS,
  JOURNEY_TOTAL_MINOR,
} from "./journey-data";
import type { JourneyController, JourneyDebugState, JourneyRendererMode } from "./journey-scene";
import styles from "./journey-experience.module.css";

declare global {
  interface Window {
    __receiptJourney?: {
      readonly state: JourneyDebugState | null;
    };
  }
}

export function JourneyExperience() {
  const rootRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<HTMLDivElement>(null);
  const progressRef = useRef<HTMLDivElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const verifyChapterRef = useRef<HTMLElement>(null);
  const organizeChapterRef = useRef<HTMLElement>(null);
  const understandChapterRef = useRef<HTMLElement>(null);
  const verifyCopyRef = useRef<HTMLDivElement>(null);
  const organizeCopyRef = useRef<HTMLDivElement>(null);
  const understandCopyRef = useRef<HTMLDivElement>(null);
  const controllerRef = useRef<JourneyController | null>(null);

  const [readyMode, setReadyMode] = useState<"loading" | "ready" | "fallback">("loading");
  const [rendererMode, setRendererMode] = useState<JourneyRendererMode>("loading");
  const [activeChapter, setActiveChapter] = useState<0 | 1 | 2>(0);
  const [reviewed, setReviewed] = useState(false);
  const [fanOpen, setFanOpen] = useState(false);
  const [selectedRecord, setSelectedRecord] = useState<0 | 1 | 2>(0);

  useEffect(() => {
    const root = rootRef.current;
    const world = worldRef.current;
    const verifyChapter = verifyChapterRef.current;
    const organizeChapter = organizeChapterRef.current;
    const understandChapter = understandChapterRef.current;
    const verifyCopy = verifyCopyRef.current;
    const organizeCopy = organizeCopyRef.current;
    const understandCopy = understandCopyRef.current;

    if (
      !root ||
      !world ||
      !verifyChapter ||
      !organizeChapter ||
      !understandChapter ||
      !verifyCopy ||
      !organizeCopy ||
      !understandCopy
    ) {
      return;
    }

    let cancelled = false;
    let mountedController: JourneyController | null = null;

    void import("./journey-scene")
      .then(({ mountJourneyScene }) => {
        if (cancelled) return;

        mountedController = mountJourneyScene(
          {
            root,
            world,
            progressLine: progressRef.current,
            navigation: navRef.current,
            chapters: [verifyChapter, organizeChapter, understandChapter],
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
        );
        controllerRef.current = mountedController;

        Object.defineProperty(window, "__receiptJourney", {
          configurable: true,
          value: {
            get state() {
              return mountedController?.getDebugState() ?? null;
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
  }, []);

  const currentChapter = JOURNEY_CHAPTERS[activeChapter];
  const currentRecord = JOURNEY_RECORDS[selectedRecord];
  const controlsDisabled = readyMode !== "ready";

  const handleChapterClick = (index: 0 | 1 | 2, detail: number) => {
    const controller = controllerRef.current;
    if (controller && readyMode === "ready") {
      controller.goToChapter(index, detail === 0);
      return;
    }
    const target = [
      verifyChapterRef.current,
      organizeChapterRef.current,
      understandChapterRef.current,
    ][index];
    target?.scrollIntoView({ behavior: "instant", block: "start" });
    setActiveChapter(index);
  };

  const handleFollowReceipt = (event: React.MouseEvent<HTMLAnchorElement>) => {
    const target = organizeChapterRef.current;
    if (!target) return;
    event.preventDefault();
    const controller = controllerRef.current;
    if (controller && readyMode === "ready") {
      controller.goToChapter(1, event.detail === 0);
    } else {
      target.scrollIntoView({ behavior: "instant", block: "start" });
      setActiveChapter(1);
    }
  };

  const handleRecordSelect = (index: 0 | 1 | 2) => {
    setSelectedRecord(index);
    controllerRef.current?.selectRecord(index);
  };

  return (
    <div ref={rootRef} className={styles.journeyRoot} data-journey-stage="true">
      <div className={styles.storyTrack} aria-hidden="true">
        <div ref={progressRef} className={styles.storyProgress} />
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
          chapters, inspect the fictional example records below, or sign in to your merchant
          workspace.
        </div>
      </div>

      <section
        ref={verifyChapterRef}
        className={`${styles.chapter} ${styles.verifyChapter}`}
        id="verify"
        aria-labelledby="verify-title"
      >
        <div ref={verifyCopyRef} className={styles.chapterCopy}>
          <p className={styles.chapterIndex}>Verify. With your own judgement.</p>
          <h1 id="verify-title" className={styles.chapterTitle}>
            <span>A record</span> <span>worth keeping.</span>
          </h1>
          <p className={styles.description}>
            Every payment has a story. Start with the reference, keep the evidence close, and make
            the decision yours.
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
            <a className={styles.quietAction} href="#organize" onClick={handleFollowReceipt}>
              Follow the receipt
            </a>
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
      </section>

      <section
        ref={organizeChapterRef}
        className={styles.chapter}
        id="organize"
        aria-labelledby="organize-title"
      >
        <div ref={organizeCopyRef} className={styles.chapterCopy}>
          <p className={styles.chapterIndex}>Organize. Keep the context.</p>
          <h2 id="organize-title" className={styles.chapterHeading}>
            <span>Every detail.</span> <span>In its place.</span>
          </h2>
          <p className={styles.description}>
            The receipt, the reference, the decision. One connected paper trail, ready whenever you
            need it.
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
              Each example keeps its reference and review history. Nothing in this illustration is
              saved.
            </span>
          </p>
        </div>
      </section>

      <section
        ref={understandChapterRef}
        className={styles.chapter}
        id="understand"
        aria-labelledby="understand-title"
      >
        <div ref={understandCopyRef} className={styles.chapterCopy}>
          <p className={styles.chapterIndex}>Understand. See what adds up.</p>
          <h2 id="understand-title" className={styles.chapterHeading}>
            <span>A little clarity.</span> <span>A bigger picture.</span>
          </h2>
          <p className={styles.description}>
            Open the ledger. See how each recorded decision contributes to the whole.
          </p>
          <p className={styles.income}>
            <small>ETB</small>
            <span>{formatJourneyMoney(JOURNEY_TOTAL_MINOR)}</span>
          </p>
          <p className={styles.incomeCaption}>Three fictional, manually confirmed examples.</p>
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
          <p className={styles.recordDetail} aria-live="polite">
            {formatRecordDetail(currentRecord)}
          </p>
        </div>
      </section>

      <nav ref={navRef} className={styles.chapterNav} aria-label="Explore the three chapters">
        <div className={styles.chapterTabs}>
          {JOURNEY_CHAPTERS.map((chapter) => (
            <button
              key={chapter.id}
              type="button"
              data-chapter={chapter.index}
              aria-controls={chapter.id}
              aria-pressed={activeChapter === chapter.index}
              onClick={(event) => handleChapterClick(chapter.index, event.detail)}
            >
              <span className={styles.chapterTabIndex}>{chapter.numberLabel}</span>
              {chapter.tabLabel}
            </button>
          ))}
        </div>
        <div className={styles.navRight}>
          <span className={styles.scrollLabel}>
            Scroll to follow the receipt
            <ArrowDownIcon size={14} />
          </span>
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
        </div>
      </nav>
    </div>
  );
}
