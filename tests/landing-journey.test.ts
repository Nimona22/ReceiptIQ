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

describe("ReceiptIQ combined landing page (ThreeCardHero + contained Journey)", () => {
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

  it("composes one coherent landing page in the approved section order with a single h1", () => {
    const landingPage = readSource("src/components/landing/landing-hero-page.tsx");
    const heroUi = readSource("src/components/landing/three-card-hero.tsx");
    const journeyUi = readSource("src/components/landing/journey-experience.tsx");
    const landingCss = readSource("src/app/landing.css");

    // Server shell + landmarks + account CTAs + trust destinations preserved.
    assert.doesNotMatch(landingPage, /^"use client"/m);
    assert.equal((landingPage.match(/<header\b/g) ?? []).length, 1);
    assert.equal((landingPage.match(/<main\b/g) ?? []).length, 1);
    assert.equal((landingPage.match(/<footer\b/g) ?? []).length, 0);
    assert.equal((journeyUi.match(/<footer\b/g) ?? []).length, 1);
    assert.match(landingPage, /id="main-content"/);
    assert.match(landingPage, /id="how-it-works"/);
    assert.match(landingPage, /id="trust-boundary"/);
    assert.match(landingPage, /href="#receipt-journey"/);
    assert.match(landingPage, /href="\/sign-in"/);
    assert.match(landingPage, /href="\/sign-up"/);
    assert.match(landingPage, /No bank or payment-provider integration is connected\./);

    // Approved vertical order:
    // ThreeCardHero -> merged (#how-it-works + #trust-boundary) -> JourneyExperience closing footer.
    const heroPos = landingPage.indexOf("<ThreeCardHero");
    const workflowPos = landingPage.indexOf('id="how-it-works"');
    const trustPos = landingPage.indexOf('id="trust-boundary"');
    const journeyPos = landingPage.indexOf("<JourneyExperience");
    assert.ok(heroPos > 0 && workflowPos > heroPos);
    assert.ok(trustPos > workflowPos);
    assert.ok(journeyPos > trustPos);
    assert.doesNotMatch(landingPage, /landing-closing-band/);

    // Exactly one h1 across the composed landing page (in ThreeCardHero).
    assert.equal((landingPage.match(/<h1\b/g) ?? []).length, 0);
    assert.equal((heroUi.match(/<h1\b/g) ?? []).length, 1);
    assert.equal((journeyUi.match(/<h1\b/g) ?? []).length, 0);
    assert.match(journeyUi, /id="receipt-journey"/);
    assert.match(journeyUi, /id="closing-cta-title"/);
    assert.match(journeyUi, /href="#main-content"/);
    assert.match(journeyUi, /<h2\b/);
    assert.match(journeyUi, /<h3\b/);

    // Hero includes quick payment code routing and Sign in / Start workspace CTAs, with no Pause/Resume UI.
    assert.match(heroUi, /href="\/sign-up"/);
    assert.match(heroUi, /href="\/sign-in"/);
    assert.match(heroUi, /\/pay\/\$\{encodeURIComponent/);
    assert.doesNotMatch(heroUi, /Pause|Resume/i);
    assert.doesNotMatch(journeyUi, /Pause|Resume/i);

    // Prototype chrome, out/ imports, and ProofToLedgerStack remain retired.
    assert.equal(
      fs.existsSync(path.join(ROOT, "src/components/landing/proof-to-ledger-stack.tsx")),
      false,
    );
    assert.doesNotMatch(landingCss, /\.proof-/);
  });

  it("contains Journey within its own section, defers its runtime, and keeps scenes independent", () => {
    const heroUi = readSource("src/components/landing/three-card-hero.tsx");
    const heroScene = readSource("src/components/landing/three-card-scene.ts");
    const journeyUi = readSource("src/components/landing/journey-experience.tsx");
    const journeyScene = readSource("src/components/landing/journey-scene.ts");
    const journeyCss = readSource("src/components/landing/journey-experience.module.css");

    // Journey stage is sticky-contained, never viewport-fixed.
    assert.match(journeyCss, /position:\s*sticky/);
    assert.doesNotMatch(journeyCss, /position:\s*fixed/);

    // Relocated Journey computes chapter 0 from its own scrollStart, never hardcoded page top 0.
    assert.doesNotMatch(journeyScene, /index === 0 \? 0\s*:/);
    assert.match(journeyScene, /scrollStart/);

    // Heavy Journey runtime import is deferred behind IntersectionObserver.
    assert.match(journeyUi, /IntersectionObserver/);
    assert.match(journeyUi, /shouldLoadRuntime/);
    assert.match(journeyUi, /import\("\.\/journey-scene"\)/);

    // Top hero runtime is lazy-loaded, does not spawn a competing Lenis instance,
    // and returns React-owned card nodes to cardPool on dispose.
    assert.match(heroUi, /import\("\.\/three-card-scene"\)/);
    assert.doesNotMatch(heroScene, /from ["']lenis["']/);
    assert.match(heroScene, /cardPool\.appendChild/);

    // Lifecycle hygiene across all landing runtime modules.
    for (const source of [heroUi, heroScene, journeyUi, journeyScene]) {
      assert.doesNotMatch(source, /About this study/);
      assert.doesNotMatch(source, /receipt-three-ideas/);
      assert.doesNotMatch(source, /from ["'][^"']*out\//);
      assert.doesNotMatch(source, /ProofToLedgerStack/);
      assert.doesNotMatch(source, /globalTimeline/);
      assert.doesNotMatch(source, /\bconsole\./);
    }
  });
});
