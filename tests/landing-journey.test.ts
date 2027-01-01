import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
  clampValue,
  formatJourneyMoney,
  formatJourneyWholeEtb,
  formatRecordDetail,
  JOURNEY_CHAPTERS,
  JOURNEY_CUMULATIVE_MINOR,
  JOURNEY_RECORDS,
  JOURNEY_TOTAL_MINOR,
  phaseProgress,
  smootherstep,
  stepSpring,
} from "../src/components/landing/journey-data";

const ROOT = process.cwd();

function readSource(relativePath: string): string {
  return fs.readFileSync(path.join(ROOT, relativePath), "utf8");
}

describe("ReceiptIQ landing 3D Journey integration", () => {
  it("computes deterministic fictional minor-unit totals and manual-confirmation labels", () => {
    assert.deepEqual(
      JOURNEY_RECORDS.map((record) => record.amountMinor),
      [50000, 45000, 30000],
    );
    assert.equal(JOURNEY_TOTAL_MINOR, 125000);
    assert.deepEqual(JOURNEY_CUMULATIVE_MINOR, [50000, 95000, 125000]);
    assert.equal(formatJourneyMoney(JOURNEY_TOTAL_MINOR), "1,250.00");
    assert.equal(formatJourneyWholeEtb(50000), "ETB 500");

    for (const record of JOURNEY_RECORDS) {
      assert.ok(Number.isInteger(record.amountMinor));
      const detail = formatRecordDetail(record);
      assert.match(detail, /Manually confirmed/);
      assert.doesNotMatch(detail, /bank-verified|provider verified/i);
    }

    assert.deepEqual(
      JOURNEY_CHAPTERS.map((chapter) => chapter.id),
      ["verify", "organize", "understand"],
    );
  });

  it("keeps easing and damped spring integration bounded and convergent", () => {
    assert.equal(smootherstep(-0.5), 0);
    assert.equal(smootherstep(0), 0);
    assert.equal(smootherstep(0.5), 0.5);
    assert.equal(smootherstep(1), 1);
    assert.equal(smootherstep(2), 1);
    assert.ok(Math.abs(phaseProgress(0.5, 0.2, 0.8) - 0.5) < 1e-12);
    assert.equal(clampValue(5, -1, 1), 1);

    let value = 0;
    let velocity = 0.8;
    const target = 0.4;
    for (let step = 0; step < 180; step += 1) {
      [value, velocity] = stepSpring(value, velocity, target, 1 / 60);
      assert.ok(Number.isFinite(value) && Number.isFinite(velocity));
    }
    assert.ok(Math.abs(value - target) < 0.001, `expected spring to settle near ${target}`);
    assert.ok(Math.abs(velocity) < 0.001);
  });

  it("preserves the server-side merchant routing matrix in src/app/page.tsx", () => {
    const pageSource = readSource("src/app/page.tsx");
    assert.match(pageSource, /context\.mode === "demo"[\s\S]*<DemoDashboardView/);
    assert.match(pageSource, /context\.mode === "unauthenticated"[\s\S]*<LandingHeroPage/);
    assert.match(pageSource, /context\.mode !== "live"[\s\S]*<MerchantAccessGate/);
    assert.match(pageSource, /<LiveDashboardView context=\{context\}/);
  });

  it("integrates one coherent landing page without prototype chrome or retired stack", () => {
    const landingPage = readSource("src/components/landing/landing-hero-page.tsx");
    const journeyUi = readSource("src/components/landing/journey-experience.tsx");
    const journeyScene = readSource("src/components/landing/journey-scene.ts");
    const landingCss = readSource("src/app/landing.css");

    // Server shell + landmarks + account CTAs + trust destinations preserved.
    assert.doesNotMatch(landingPage, /^"use client"/m);
    assert.equal((landingPage.match(/<header\b/g) ?? []).length, 1);
    assert.equal((landingPage.match(/<main\b/g) ?? []).length, 1);
    assert.equal((landingPage.match(/<footer\b/g) ?? []).length, 1);
    assert.match(landingPage, /id="main-content"/);
    assert.match(landingPage, /id="how-it-works"/);
    assert.match(landingPage, /id="trust-boundary"/);
    assert.match(landingPage, /href="\/sign-in"/);
    assert.match(landingPage, /href="\/sign-up"/);
    assert.match(landingPage, /No bank or payment-provider integration is connected\./);

    // Exactly one h1 across the composed landing page (inside Chapter 1 of JourneyExperience).
    assert.equal((landingPage.match(/<h1\b/g) ?? []).length, 0);
    assert.equal((journeyUi.match(/<h1\b/g) ?? []).length, 1);

    // Prototype chrome, out/ imports, and ProofToLedgerStack are retired.
    for (const source of [landingPage, journeyUi, journeyScene]) {
      assert.doesNotMatch(source, /About this study/);
      assert.doesNotMatch(source, /receipt-three-ideas/);
      assert.doesNotMatch(source, /from ["'][^"']*out\//);
      assert.doesNotMatch(source, /ProofToLedgerStack/);
    }
    assert.equal(
      fs.existsSync(path.join(ROOT, "src/components/landing/proof-to-ledger-stack.tsx")),
      false,
    );
    assert.doesNotMatch(landingCss, /\.proof-/);

    // Lifecycle hygiene: lazy dynamic import, no globalTimeline pause/resume, no console logging.
    assert.match(journeyUi, /import\("\.\/journey-scene"\)/);
    assert.doesNotMatch(journeyScene, /globalTimeline/);
    assert.doesNotMatch(journeyScene, /\bconsole\./);
    assert.doesNotMatch(journeyUi, /\bconsole\./);
  });
});
