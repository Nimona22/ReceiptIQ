export type JourneyRecord = {
  readonly id: number;
  readonly reference: string;
  readonly label: string;
  readonly amountMinor: number;
};

export type JourneyChapterId = "verify" | "organize" | "understand";

export type JourneyChapterMeta = {
  readonly index: 0 | 1 | 2;
  readonly id: JourneyChapterId;
  readonly numberLabel: string;
  readonly tabLabel: string;
  readonly sceneLabel: string;
};

export const JOURNEY_RECORDS: readonly [JourneyRecord, JourneyRecord, JourneyRecord] = [
  { id: 0, reference: "DEMO-0480", label: "Stationery order", amountMinor: 50000 },
  { id: 1, reference: "DEMO-0481", label: "Campus printing", amountMinor: 45000 },
  { id: 2, reference: "DEMO-0482", label: "Class supplies", amountMinor: 30000 },
];

export const JOURNEY_TOTAL_MINOR: number = JOURNEY_RECORDS.reduce(
  (sum, record) => sum + record.amountMinor,
  0,
);

export const JOURNEY_CUMULATIVE_MINOR: readonly [number, number, number] = [
  JOURNEY_RECORDS[0].amountMinor,
  JOURNEY_RECORDS[0].amountMinor + JOURNEY_RECORDS[1].amountMinor,
  JOURNEY_RECORDS[0].amountMinor + JOURNEY_RECORDS[1].amountMinor + JOURNEY_RECORDS[2].amountMinor,
];

export const JOURNEY_CHAPTERS: readonly [
  JourneyChapterMeta,
  JourneyChapterMeta,
  JourneyChapterMeta,
] = [
  {
    index: 0,
    id: "verify",
    numberLabel: "01",
    tabLabel: "Verify",
    sceneLabel: "The review table",
  },
  {
    index: 1,
    id: "organize",
    numberLabel: "02",
    tabLabel: "Organize",
    sceneLabel: "The living archive",
  },
  {
    index: 2,
    id: "understand",
    numberLabel: "03",
    tabLabel: "Understand",
    sceneLabel: "The unfolding ledger",
  },
];

export const JOURNEY_MOTION = {
  navigation: 1.2,
  scrollDamping: 10,
  springMass: 1,
  springStiffness: 100,
  springDamping: 10,
} as const;

export function formatJourneyMoney(minor: number): string {
  return (minor / 100).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function formatJourneyWholeEtb(minor: number): string {
  return `ETB ${(minor / 100).toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  })}`;
}

export function formatRecordDetail(record: JourneyRecord): string {
  return `${record.label}. ${record.reference}. ETB ${formatJourneyMoney(record.amountMinor)}. Manually confirmed.`;
}

export function clampValue(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function lerpValue(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function dampValue(current: number, target: number, lambda: number, delta: number): number {
  return lerpValue(current, target, 1 - Math.exp(-lambda * delta));
}

/**
 * Quintic smootherstep: zero velocity and acceleration at either end keeps
 * reversed scrolling continuous.
 */
export function smootherstep(value: number): number {
  const t = clampValue(value, 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
}

export function phaseProgress(value: number, start: number, end: number): number {
  return smootherstep((value - start) / (end - start));
}

const SPRING_DECAY = JOURNEY_MOTION.springDamping / (2 * JOURNEY_MOTION.springMass);
const SPRING_FREQUENCY = Math.sqrt(
  JOURNEY_MOTION.springStiffness / JOURNEY_MOTION.springMass - SPRING_DECAY * SPRING_DECAY,
);

/**
 * Exact damped spring integration preserves velocity through a retarget or drag.
 */
export function stepSpring(
  value: number,
  velocity: number,
  target: number,
  delta: number,
): readonly [number, number] {
  const offset = value - target;
  const decay = Math.exp(-SPRING_DECAY * delta);
  const cosine = Math.cos(SPRING_FREQUENCY * delta);
  const sine = Math.sin(SPRING_FREQUENCY * delta);
  const wave = (velocity + SPRING_DECAY * offset) / SPRING_FREQUENCY;
  return [
    target + decay * (offset * cosine + wave * sine),
    decay * (velocity * cosine - (SPRING_DECAY * wave + SPRING_FREQUENCY * offset) * sine),
  ];
}
