import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

// Supply an isolated server's landing URL. This test never starts/stops servers
// or changes application routes, configuration, dependencies, or scene clocks.
const url = process.argv[2] ?? process.env.LANDING_TEXT_MOTION_URL;
assert.ok(url, "Usage: node tests/landing-text-motion.browser.mjs <landing-url>");
const require = createRequire(import.meta.url);
let playwright;
try {
  playwright = require("playwright");
} catch {
  const cache = path.join(process.env.LOCALAPPDATA, "npm-cache", "_npx");
  for (const entry of fs.readdirSync(cache)) {
    const candidate = path.join(cache, entry, "node_modules", "playwright");
    if (fs.existsSync(candidate)) {
      playwright = require(candidate);
      break;
    }
  }
}
assert.ok(playwright, "An existing Playwright installation is required.");
const evidence = path.resolve("test-results/landing-text-motion");
fs.mkdirSync(evidence, { recursive: true });
const browser = await playwright.chromium.launch({ channel: "chrome", headless: true });
const errors = [];
const report = {};
const watch = (page) => {
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
};
try {
  const source = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    recordVideo: {
      dir: path.join(evidence, "live-motion-video"),
      size: { width: 1440, height: 900 },
    },
  });
  watch(source);
  await source.goto(url, { waitUntil: "domcontentloaded", timeout: 120000 });
  await source.evaluate(() => document.fonts.ready);
  const fixture = await source.evaluate(() => ({
    classes: document.documentElement.className,
    head: [...document.head.querySelectorAll('link[rel="stylesheet"],link[as="font"],style')]
      .map((e) => e.outerHTML)
      .join(""),
    hero: document.querySelector("#hero").outerHTML,
    bootstrap: document.querySelector("[data-text-layer] + script").textContent,
    family: getComputedStyle(document.querySelector("#hero-title")).fontFamily,
  }));

  // A blank document with the real, already-loaded project fonts exercises the
  // early-entry precondition deterministically. The live route separately tests
  // hydration, late fonts, no JavaScript, and the existing Journey controller.
  async function early(viewport, label, interrupt, fail = false) {
    const context = await browser.newContext({
      viewport,
      recordVideo:
        label === "desktop"
          ? {
              dir: path.join(evidence, "text-entrance-video"),
              size: viewport,
            }
          : undefined,
    });
    const page = await context.newPage();
    watch(page);
    const fixtureUrl = new URL("/text-motion-browser-fixture", url).href;
    await page.route(fixtureUrl, (route) =>
      route.fulfill({
        contentType: "text/html",
        body:
          '<!doctype html><html class="' +
          fixture.classes +
          '"><head>' +
          fixture.head +
          "</head><body></body></html>",
      }),
    );
    await page.goto(fixtureUrl);
    await page.evaluate(async (family) => {
      await document.fonts.load("560 62px " + family, "Every detail, in perspective.");
      await document.fonts.load("400 17px " + family, "Create ETB payment requests");
      await Promise.all([...document.fonts].map((font) => font.load()));
      await document.fonts.ready;
    }, fixture.family);
    await page.evaluate(
      ({ hero, bootstrap, fail }) => {
        window.textAnimations = [];
        const animate = Element.prototype.animate;
        Element.prototype.animate = function (frames, timing) {
          if (fail && window.textAnimations.length === 1)
            throw Error("Simulated animation failure");
          const animation = animate.call(this, frames, timing);
          window.textAnimations.push({
            animation,
            frames,
            timing,
            text: this.textContent,
            tag: this.tagName,
          });
          return animation;
        };
        const container = document.createElement("div");
        container.innerHTML = hero;
        container.querySelectorAll("script").forEach((e) => e.remove());
        document.body.append(container);
        const root = container.querySelector("[data-text-layer]").parentElement;
        const script = document.createElement("script");
        script.textContent = bootstrap;
        root.append(script);
      },
      { ...fixture, fail },
    );
    const animations = await page.evaluate(() =>
      window.textAnimations.map(({ frames, timing, text, tag }) => ({ frames, timing, text, tag })),
    );
    if (!fail) {
      assert.equal(
        animations.filter((a) => a.frames[0].transform).length,
        2,
        label + " measures two visual lines",
      );
      assert.deepEqual(
        animations
          .filter((a) => a.frames[0].transform)
          .map((a) => [a.timing.duration, a.timing.delay]),
        [
          [550, 0],
          [550, 70],
        ],
      );
      const paragraph = animations.find((a) => a.tag === "P");
      assert.equal(paragraph.timing.duration, 300);
      assert.equal(paragraph.timing.delay, 120);
      assert.equal(paragraph.frames[0].filter, "blur(2px)");
    } else
      assert.equal(animations.length, 1, "initialization failed partway through and recovered");
    if (label === "desktop") {
      await page.evaluate(() =>
        window.textAnimations.forEach(({ animation }) => {
          animation.pause();
          animation.currentTime = 180;
        }),
      );
      const mid = await page.evaluate(() => ({
        opacity: getComputedStyle(document.querySelector("#hero-title")).opacity,
        blur: getComputedStyle(document.querySelector("#hero-title + p")).filter,
        transforms: [
          ...document.querySelector("[data-text-layer]").shadowRoot.querySelectorAll("span"),
        ]
          .map((e) => getComputedStyle(e).transform)
          .filter((t) => t !== "none"),
      }));
      assert.equal(mid.opacity, "0");
      assert.notEqual(mid.blur, "none");
      assert.equal(mid.transforms.length, 2);
      await page.screenshot({ path: path.join(evidence, "text-desktop-mid.png") });
      report.midEntrance = mid;
      await page.evaluate(() => window.textAnimations.forEach(({ animation }) => animation.play()));
    }
    if (interrupt) await interrupt(page);
    await page.waitForTimeout(800);
    await page.waitForFunction(
      () => document.querySelector("[data-text-layer]").shadowRoot.childElementCount === 0,
      null,
      { timeout: 5000 },
    );
    const final = await page.evaluate(() => {
      const h = document.querySelector("#hero-title");
      const selection = getSelection();
      selection.selectAllChildren(h);
      const copied = selection.toString();
      selection.removeAllRanges();
      return {
        copied,
        opacity: getComputedStyle(h).opacity,
        blur: getComputedStyle(h.nextElementSibling).filter,
        temporaryLines: document.querySelector("[data-text-layer]").shadowRoot.childElementCount,
        overflow: document.documentElement.scrollWidth > innerWidth,
      };
    });
    assert.equal(final.copied, "Every detail, in perspective.");
    assert.equal(final.opacity, "1");
    assert.equal(final.blur, "none");
    assert.equal(final.temporaryLines, 0);
    assert.equal(final.overflow, false);
    await page.screenshot({ path: path.join(evidence, "text-" + label + ".png") });
    await context.close();
    return { animations, final };
  }
  report.earlyDesktop = await early({ width: 1440, height: 900 }, "desktop");
  report.earlyMobile = await early({ width: 390, height: 844 }, "mobile");
  report.resize = await early({ width: 1440, height: 900 }, "resize", (page) =>
    page.setViewportSize({ width: 390, height: 844 }),
  );
  report.preferenceChange = await early({ width: 1440, height: 900 }, "preference", (page) =>
    page.emulateMedia({ reducedMotion: "reduce" }),
  );

  report.failedInitialization = await early(
    { width: 1440, height: 900 },
    "failed-initialization",
    undefined,
    true,
  );
  const late = await browser.newPage();
  watch(late);
  await late.addInitScript(() => {
    window.entranceCalls = 0;
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (...args) {
      window.entranceCalls++;
      return animate.apply(this, args);
    };
  });
  await late.route("**/*.woff2*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 900));
    await route.continue();
  });
  await late.goto(url, { waitUntil: "domcontentloaded" });
  await late.evaluate(() => document.fonts.ready);
  await late.waitForTimeout(900);
  report.lateFonts = await late.evaluate(() => ({
    calls: window.entranceCalls,
    opacity: getComputedStyle(document.querySelector("#hero-title")).opacity,
  }));
  assert.deepEqual(report.lateFonts, { calls: 0, opacity: "1" });
  await late.close();

  for (const [label, options] of [
    ["no-javascript", { javaScriptEnabled: false }],
    ["reduced-motion", { reducedMotion: "reduce" }],
  ]) {
    const context = await browser.newContext({ ...options, viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    watch(page);
    await page.goto(url, { waitUntil: "domcontentloaded" });
    await page.evaluate(() => document.fonts.ready);
    await page
      .getByRole("heading", { name: "Every detail, in perspective.", exact: true })
      .waitFor();
    assert.equal(
      await page.locator("#hero-title").evaluate((e) => getComputedStyle(e).opacity),
      "1",
    );
    assert.equal(
      await page.locator("[data-text-layer]").evaluate((e) => e.shadowRoot?.childElementCount ?? 0),
      0,
    );
    await page.screenshot({ path: path.join(evidence, label + ".png"), fullPage: true });
    report[label] = "readable without entrance";
    await context.close();
  }

  await source.locator("#receipt-journey").scrollIntoViewIfNeeded();
  await source.waitForFunction(() => window.__receiptJourney?.state?.renderer === "webgl", null, {
    timeout: 90000,
  });
  async function pose(progress) {
    await source.evaluate((p) => {
      const { start, end } = window.__receiptJourney.state.scrollRange;
      scrollTo(0, start + (end - start) * p);
    }, progress);
    await source.waitForFunction((expected) => {
      const s = window.__receiptJourney.state;
      return (
        Math.abs(s.targetProgress - expected) < 0.002 &&
        Math.abs(s.scrollProgress - s.targetProgress) < 0.00001
      );
    }, progress);
    return source.evaluate(() => ({
      state: window.__receiptJourney.state,
      headings: [...document.querySelectorAll('[id^="journey-"][id$="-title"]')].map((h) => ({
        text: h.textContent,
        parentTransform: getComputedStyle(h.parentElement).transform,
        lines: [...h.querySelectorAll("[data-text-line]")].map((e) => e.style.transform),
      })),
    }));
  }
  const first = await pose(0.35);
  for (const p of [0.94, 0.06, 0.67, 0.47, 0.27]) {
    await source.evaluate((progress) => {
      const { start, end } = window.__receiptJourney.state.scrollRange;
      scrollTo(0, start + (end - start) * progress);
    }, p);
  }
  const returned = await pose(0.35);
  assert.deepEqual(
    returned.headings,
    first.headings,
    "reverse/rapid scroll returns the exact same heading poses",
  );
  report.journey = [];
  for (const p of [0.06, 0.47, 0.94]) {
    const snapshot = await pose(p);
    assert.ok(snapshot.headings.every((h) => h.parentTransform === "none"));
    assert.ok(snapshot.headings[snapshot.state.chapter].lines.every((t) => t === "translateY(0%)"));
    await source.screenshot({
      path: path.join(evidence, "journey-hold-" + snapshot.state.chapter + ".png"),
    });
    report.journey.push(snapshot);
  }
  for (const i of [1, 0, 2]) {
    await source.locator('[data-chapter="' + i + '"]').focus();
    await source.keyboard.press("Enter");
    await source.waitForFunction((index) => window.__receiptJourney.state.chapter === index, i);
    assert.equal(
      await source.locator('[data-chapter="' + i + '"]').getAttribute("aria-pressed"),
      "true",
    );
  }
  report.flow = [];
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 1200, height: 500 },
  ]) {
    await source.setViewportSize(viewport);
    await source.waitForFunction(() => window.__receiptJourney.state.stickyMode === "flow");
    for (const i of [1, 2, 0]) {
      await source.locator('[data-chapter="' + i + '"]').focus();
      await source.keyboard.press("Enter");
      await source.waitForFunction((index) => window.__receiptJourney.state.chapter === index, i);
      const transforms = await source
        .locator(
          '[id="journey-' + ["verify", "organize", "understand"][i] + '-title"] [data-text-line]',
        )
        .evaluateAll((lines) => lines.map((line) => getComputedStyle(line).transform));
      assert.ok(transforms.every((transform) => transform === "none"));
    }
    report.flow.push({ viewport, mode: "flow", selectedHeadings: "immediate, no transforms" });
  }
  await source.close();
  assert.deepEqual(errors, []);
  report.errors = errors;
  fs.writeFileSync(path.join(evidence, "motion-checks.json"), JSON.stringify(report, null, 2));
  console.log(
    "Text entrance, interruption, no-JS, reduced motion, reversible Journey, and keyboard chapter checks passed.",
  );
} finally {
  await browser.close();
}
