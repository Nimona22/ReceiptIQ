"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BrandMark } from "@/components/brand";
import {
  ArrowRightIcon,
  CheckCircleIcon,
  CompassIcon,
  InboxIcon,
  LockIcon,
  ReceiptTextIcon,
  ShieldCheckIcon,
  TrendingUpIcon,
  UserIcon,
} from "@/components/icons";
import { formatJourneyMoney, formatJourneyWholeEtb, JOURNEY_RECORDS } from "./journey-data";
import type {
  ThreeCardController,
  ThreeCardDebugState,
  ThreeCardRendererMode,
} from "./three-card-scene";
import styles from "./three-card-hero.module.css";
import { HeroTextMotion } from "./text-motion";

declare global {
  interface Window {
    __receiptHero?: {
      readonly state: ThreeCardDebugState | null;
      sample: (time: number) => ThreeCardDebugState | null;
      inspect: (index: 0 | 1 | 2) => void;
    };
  }
}

const HERO_CONCEPTS = [
  {
    index: 0 as const,
    id: "verify" as const,
    title: "Verify",
    description: "Your review gives the evidence context.",
    caption:
      "A reference arrives. A merchant reviews it. Confirmation is always a recorded human decision.",
    icon: ShieldCheckIcon,
  },
  {
    index: 1 as const,
    id: "organize" as const,
    title: "Organize",
    description: "One connected, searchable paper trail.",
    caption:
      "The same three fictional submissions find their place, with their references and receipts connected.",
    icon: InboxIcon,
  },
  {
    index: 2 as const,
    id: "understand" as const,
    title: "Understand",
    description: "Clear numbers, grounded in the records.",
    caption:
      "ETB 500, 450, and 300 contribute to an example ETB 1,250 total. All three are illustrative manual confirmations.",
    icon: TrendingUpIcon,
  },
] as const;

export function ThreeCardHero() {
  const router = useRouter();
  const stageRef = useRef<HTMLDivElement>(null);
  const cardPoolRef = useRef<HTMLDivElement>(null);
  const verifyCardRef = useRef<HTMLElement>(null);
  const organizeCardRef = useRef<HTMLElement>(null);
  const understandCardRef = useRef<HTMLElement>(null);
  const reviewRowRefs = useRef<Array<HTMLDivElement | null>>([]);
  const archiveRowRefs = useRef<Array<HTMLDivElement | null>>([]);
  const miniFolderRef = useRef<HTMLDivElement>(null);
  const barRefs = useRef<Array<HTMLDivElement | null>>([]);
  const dotRefs = useRef<Array<SVGCircleElement | null>>([]);
  const reviewNumberRef = useRef<HTMLSpanElement>(null);
  const organizeNumberRef = useRef<HTMLSpanElement>(null);
  const incomeNumberRef = useRef<HTMLSpanElement>(null);
  const ringRef = useRef<SVGCircleElement>(null);
  const lineRef = useRef<SVGPathElement>(null);
  const typedReferenceRef = useRef<HTMLSpanElement>(null);
  const typingMarkRef = useRef<HTMLSpanElement>(null);
  const loopProgressRef = useRef<HTMLSpanElement>(null);
  const controllerRef = useRef<ThreeCardController | null>(null);

  const [paymentCode, setPaymentCode] = useState("");
  const [activeConcept, setActiveConcept] = useState<0 | 1 | 2>(0);
  const [announceCaption, setAnnounceCaption] = useState(false);
  const [reviewedCount, setReviewedCount] = useState(0);
  const [selectedRecord, setSelectedRecord] = useState<0 | 1 | 2>(0);
  const [announceDetail, setAnnounceDetail] = useState(false);
  const [rendererMode, setRendererMode] = useState<ThreeCardRendererMode>("loading");
  const [pointerNote, setPointerNote] = useState("Move your cursor to explore the depth");

  useEffect(() => {
    const stage = stageRef.current;
    const cardPool = cardPoolRef.current;
    const verifyCard = verifyCardRef.current;
    const organizeCard = organizeCardRef.current;
    const understandCard = understandCardRef.current;
    const reviewNumber = reviewNumberRef.current;
    const organizeNumber = organizeNumberRef.current;
    const incomeNumber = incomeNumberRef.current;
    const ring = ringRef.current;
    const line = lineRef.current;
    const typedReference = typedReferenceRef.current;
    const typingMark = typingMarkRef.current;
    const loopProgress = loopProgressRef.current;

    if (
      !stage ||
      !cardPool ||
      !verifyCard ||
      !organizeCard ||
      !understandCard ||
      !reviewNumber ||
      !organizeNumber ||
      !incomeNumber ||
      !ring ||
      !line ||
      !typedReference ||
      !typingMark ||
      !loopProgress
    ) {
      return;
    }

    let cancelled = false;
    let mountedController: ThreeCardController | null = null;

    void import("./three-card-scene")
      .then(({ mountThreeCardScene }) => {
        if (cancelled) return;

        mountedController = mountThreeCardScene(
          {
            stage,
            cardPool,
            cards: [verifyCard, organizeCard, understandCard],
            reviewRows: reviewRowRefs.current.filter((row): row is HTMLDivElement => row !== null),
            archiveRows: archiveRowRefs.current.filter(
              (row): row is HTMLDivElement => row !== null,
            ),
            miniFolder: miniFolderRef.current,
            bars: barRefs.current.filter((bar): bar is HTMLDivElement => bar !== null),
            dots: dotRefs.current.filter((dot): dot is SVGCircleElement => dot !== null),
            reviewNumber,
            organizeNumber,
            incomeNumber,
            ring,
            line,
            typedReference,
            typingMark,
            loopProgress,
          },
          {
            onActiveChange: (index, announce) => {
              if (!cancelled) {
                setActiveConcept(index);
                setAnnounceCaption(announce);
              }
            },
            onReviewedCountChange: (count) => {
              if (!cancelled) setReviewedCount(count);
            },
            onRendererModeChange: (mode) => {
              if (!cancelled) setRendererMode(mode);
            },
            onPointerNoteChange: (note) => {
              if (!cancelled) setPointerNote(note);
            },
          },
        );
        controllerRef.current = mountedController;

        Object.defineProperty(window, "__receiptHero", {
          configurable: true,
          value: {
            get state() {
              return mountedController?.getDebugState() ?? null;
            },
            sample(time: number) {
              return mountedController?.sample(time) ?? null;
            },
            inspect(index: 0 | 1 | 2) {
              mountedController?.inspect(index);
            },
          },
        });
      })
      .catch(() => {
        if (!cancelled) {
          setRendererMode("css-fallback");
        }
      });

    return () => {
      cancelled = true;
      mountedController?.dispose();
      mountedController = null;
      controllerRef.current = null;
      if ("__receiptHero" in window) {
        delete window.__receiptHero;
      }
    };
  }, []);

  const currentConcept = HERO_CONCEPTS[activeConcept];
  const currentRecord = JOURNEY_RECORDS[selectedRecord];
  const sanitizedPaymentCode = paymentCode.trim();

  const handlePaymentCodeSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!sanitizedPaymentCode) return;
    router.push(`/pay/${encodeURIComponent(sanitizedPaymentCode)}`);
  };

  const handleSelectConcept = (index: 0 | 1 | 2) => {
    const controller = controllerRef.current;
    if (controller) {
      controller.inspect(index);
    } else {
      setActiveConcept(index);
      setAnnounceCaption(true);
    }
  };

  const handleSelectRecord = (index: 0 | 1 | 2) => {
    if (activeConcept !== 2) {
      handleSelectConcept(2);
    }
    setSelectedRecord(index);
    setAnnounceDetail(true);
  };

  return (
    <section className={styles.hero} id="hero" aria-labelledby="hero-title">
      <div className={styles.heroWrap}>
        <div className={styles.heroCopy}>
          <p className={styles.intro}>Verify. Organize. Understand.</p>
          <HeroTextMotion>
            <h1 id="hero-title" className={styles.heroTitle}>
              Every detail, in perspective.
            </h1>
            <p className={styles.description}>
              Create ETB payment requests, review customer references, and keep every recorded total
              grounded in your merchant ledger.
            </p>
          </HeroTextMotion>
          <div className={styles.heroActions}>
            <Link className={styles.primaryCta} href="/sign-up">
              <span>Start workspace</span>
              <ArrowRightIcon size={17} />
            </Link>
            <Link className={styles.secondaryCta} href="/sign-in">
              Sign in
            </Link>
          </div>
          <form
            className={styles.codeBar}
            onSubmit={handlePaymentCodeSubmit}
            aria-label="Go to a customer payment request"
          >
            <label className={styles.codeLabel} htmlFor="hero-payment-code">
              Have a payment code?
            </label>
            <div className={styles.codeInputGroup}>
              <input
                id="hero-payment-code"
                name="paymentCode"
                type="text"
                inputMode="text"
                autoComplete="off"
                spellCheck={false}
                placeholder="Enter code"
                value={paymentCode}
                onChange={(event) => setPaymentCode(event.target.value)}
                className={styles.codeInput}
              />
              <button type="submit" className={styles.codeSubmit} disabled={!sanitizedPaymentCode}>
                <span>Pay</span>
                <ArrowRightIcon size={15} />
              </button>
            </div>
          </form>
          <p className={styles.honesty}>
            <UserIcon size={14} />
            <span>Manual confirmation stays separate from provider verification.</span>
          </p>
        </div>

        <div className={styles.showcaseFrame}>
          <div className={styles.showcase}>
            <div className={styles.sceneTop}>
              <span className={styles.liveLabel}>Three pillars, brought to life.</span>
              <span className={styles.sampleLabel}>Illustrative workflow</span>
            </div>

            <div
              ref={stageRef}
              className={styles.stage}
              id="hero-stage"
              data-renderer={rendererMode}
              role="group"
              aria-label="Interactive 3D illustration of Verify, Organize, and Understand"
            >
              <div ref={cardPoolRef} className={styles.cardPool}>
                <article
                  ref={verifyCardRef}
                  className={styles.card}
                  id="hero-verify-card"
                  aria-label="Verify, an example of manual merchant review"
                >
                  <span className={styles.cardFold} aria-hidden="true" />
                  <div className={styles.cardHeader}>
                    <h2 className={styles.cardTitle}>
                      <ShieldCheckIcon size={24} strokeWidth={1.5} />
                      Verify
                    </h2>
                    <span className={styles.cardIndex} aria-hidden="true">
                      <BrandMark size={16} />
                    </span>
                  </div>
                  <p className={styles.cardSubtitle}>A merchant’s review, made clear.</p>
                  <div className={styles.cardContent}>
                    <div className={styles.cardMetric}>
                      <div>
                        <div className={styles.metricCount} aria-hidden="true">
                          <span ref={reviewNumberRef} id="hero-review-count">
                            0
                          </span>
                          <small>/ 3</small>
                        </div>
                        <div className={styles.metricLabel}>Submissions reviewed</div>
                        <span className="sr-only">
                          An illustration of reviewing three fictional submissions.
                        </span>
                      </div>
                      <svg className={styles.progressRing} viewBox="0 0 58 58" aria-hidden="true">
                        <circle className={styles.ringTrack} cx="29" cy="29" r="24" />
                        <circle ref={ringRef} className={styles.ringFill} cx="29" cy="29" r="24" />
                      </svg>
                    </div>
                    <div className={styles.referenceField} aria-hidden="true">
                      <ReceiptTextIcon size={14} />
                      <span className={styles.referencePrefix}>Reference</span>
                      <span
                        ref={typedReferenceRef}
                        id="hero-typed-reference"
                        className={styles.typedReference}
                      />
                      <span ref={typingMarkRef} className={styles.typingMark} />
                    </div>
                    {JOURNEY_RECORDS.map((record, index) => {
                      const reviewed = index < reviewedCount;
                      return (
                        <div
                          key={record.reference}
                          ref={(node) => {
                            reviewRowRefs.current[index] = node;
                          }}
                          className={`${styles.reviewRow} ${reviewed ? styles.reviewRowReviewed : ""}`}
                        >
                          <span className={styles.reviewRowInfo}>
                            <span className={styles.rowAmount}>
                              ETB {formatJourneyMoney(record.amountMinor)}
                            </span>
                            <span className={styles.recordReference}>{record.reference}</span>
                          </span>
                          <span className={styles.reviewBadge}>
                            {reviewed ? <UserIcon size={12} /> : <LockIcon size={12} />}
                            <span>{reviewed ? "Manually confirmed" : "Pending review"}</span>
                          </span>
                        </div>
                      );
                    })}
                    <div className={styles.cardFootnote}>
                      <UserIcon size={13} />
                      <span>Illustrative merchant decisions</span>
                    </div>
                  </div>
                </article>

                <article
                  ref={organizeCardRef}
                  className={`${styles.card} ${styles.cardOrganize}`}
                  id="hero-organize-card"
                  aria-label="Organize, an example archive of three linked records"
                >
                  <div className={styles.cardHeader}>
                    <h2 className={styles.cardTitle}>
                      <InboxIcon size={24} strokeWidth={1.5} />
                      Organize
                    </h2>
                    <span className={styles.cardIndex} aria-hidden="true">
                      <BrandMark size={16} />
                    </span>
                  </div>
                  <p className={styles.cardSubtitle}>Every detail finds its place.</p>
                  <div className={styles.cardContent}>
                    <div className={styles.cardMetric}>
                      <div>
                        <div className={styles.metricCount} aria-hidden="true">
                          <span ref={organizeNumberRef} id="hero-organize-count">
                            0
                          </span>
                        </div>
                        <div className={styles.metricLabel}>Records linked together</div>
                        <span className="sr-only">
                          Three fictional records linked to their receipt references.
                        </span>
                      </div>
                      <div ref={miniFolderRef} className={styles.miniFolder} aria-hidden="true">
                        <CheckCircleIcon size={20} strokeWidth={1.5} />
                      </div>
                    </div>
                    <div className={styles.folderTabs} aria-hidden="true">
                      <span>Receipts</span>
                      <span>Requests</span>
                      <span>History</span>
                    </div>
                    <div className={styles.archiveDrawer}>
                      {JOURNEY_RECORDS.map((record, index) => (
                        <div
                          key={record.reference}
                          ref={(node) => {
                            archiveRowRefs.current[index] = node;
                          }}
                          className={styles.archiveRow}
                        >
                          <ReceiptTextIcon size={20} />
                          <div>
                            <strong>{record.label}</strong>
                            <small>{record.reference}</small>
                          </div>
                          <span className={styles.archiveAmount}>
                            {formatJourneyMoney(record.amountMinor)}
                          </span>
                          <CheckCircleIcon size={14} />
                        </div>
                      ))}
                    </div>
                    <div className={styles.cardFootnote}>
                      <LockIcon size={13} />
                      <span>References stay with their records.</span>
                    </div>
                  </div>
                </article>

                <article
                  ref={understandCardRef}
                  className={styles.card}
                  id="hero-understand-card"
                  aria-label="Understand, an example total of ETB 1,250 from three manually confirmed sample records"
                >
                  <span className={styles.cardFold} aria-hidden="true" />
                  <div className={styles.cardHeader}>
                    <h2 className={styles.cardTitle}>
                      <TrendingUpIcon size={24} strokeWidth={1.5} />
                      Understand
                    </h2>
                    <span className={styles.cardIndex} aria-hidden="true">
                      <BrandMark size={16} />
                    </span>
                  </div>
                  <p className={styles.cardSubtitle}>See how your records add up.</p>
                  <div className={styles.cardContent}>
                    <div className={styles.moneyTitle}>Example recorded income</div>
                    <div className={styles.money} aria-hidden="true">
                      <span className={styles.moneyCurrency}>ETB</span>
                      <span
                        ref={incomeNumberRef}
                        id="hero-income-number"
                        className={styles.incomeNumber}
                      >
                        0.00
                      </span>
                    </div>
                    <div className={styles.moneySubtitle}>
                      From three manually confirmed examples
                    </div>
                    <div
                      className={styles.chart}
                      role="img"
                      aria-label="Illustration of cumulative income from ETB 500, 450, and 300 records"
                    >
                      <div className={styles.chartBars} aria-hidden="true">
                        {JOURNEY_RECORDS.map((record, index) => (
                          <div
                            key={record.reference}
                            ref={(node) => {
                              barRefs.current[index] = node;
                            }}
                            className={styles.chartBar}
                          />
                        ))}
                      </div>
                      <svg className={styles.chartSvg} viewBox="0 0 290 121" aria-hidden="true">
                        <path
                          ref={lineRef}
                          className={styles.incomeLine}
                          pathLength={1}
                          d="M12 111 C35 111 39 81 58 79 S125 45 145 44 S215 12 232 12 L276 12"
                        />
                        {[
                          { cx: 58, cy: 79 },
                          { cx: 145, cy: 44 },
                          { cx: 232, cy: 12 },
                        ].map((point, index) => (
                          <circle
                            key={point.cx}
                            ref={(node) => {
                              dotRefs.current[index] = node;
                            }}
                            className={styles.chartDot}
                            cx={point.cx}
                            cy={point.cy}
                            r="3.5"
                          />
                        ))}
                      </svg>
                    </div>
                    <div
                      className={styles.chartRecords}
                      role="group"
                      aria-label="Explore the example income records"
                    >
                      {JOURNEY_RECORDS.map((record) => {
                        const idx = record.id as 0 | 1 | 2;
                        return (
                          <button
                            key={record.reference}
                            type="button"
                            data-hero-record={idx}
                            aria-pressed={selectedRecord === idx}
                            onClick={() => handleSelectRecord(idx)}
                          >
                            {formatJourneyWholeEtb(record.amountMinor)}
                          </button>
                        );
                      })}
                    </div>
                    <div
                      className={styles.chartDetail}
                      id="hero-chart-detail"
                      aria-live={announceDetail ? "polite" : "off"}
                    >
                      <UserIcon size={13} />
                      <span>
                        {currentRecord.label}. ETB {formatJourneyMoney(currentRecord.amountMinor)}.
                        Manually confirmed.
                      </span>
                    </div>
                  </div>
                </article>
              </div>
            </div>

            <div className={styles.stageBottom}>
              <span className={styles.cursorNote}>
                <CompassIcon size={14} />
                <span>{pointerNote}</span>
              </span>
              <span className={styles.loopMeter}>
                <span className={styles.loopTrack} aria-hidden="true">
                  <span ref={loopProgressRef} />
                </span>
              </span>
            </div>
          </div>
          <div
            className={styles.conceptTabs}
            id="hero-concepts"
            role="group"
            aria-label="Choose a pillar to explore"
          >
            {HERO_CONCEPTS.map(({ index, id, title, description, icon: Icon }) => (
              <button
                key={id}
                className={styles.conceptTab}
                type="button"
                data-hero-concept={index}
                aria-pressed={activeConcept === index}
                aria-controls="hero-stage hero-scene-description"
                onClick={() => handleSelectConcept(index)}
              >
                <span className={styles.tabHeading}>
                  <Icon size={18} strokeWidth={1.6} />
                  {title}
                </span>
                <span className={styles.tabDescription}>{description}</span>
              </button>
            ))}
          </div>

          <div className={styles.sceneCaption}>
            <p
              id="hero-scene-description"
              className={styles.sceneCaptionText}
              aria-live={announceCaption ? "polite" : "off"}
            >
              {currentConcept.caption}
            </p>
            <span className={styles.disclosure}>
              Fictional examples. No bank verification or connection.
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
