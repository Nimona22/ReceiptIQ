import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { spawn } from "node:child_process";

// Reuse an existing Playwright install. No downloads, hosted services or browser profiles.
const require = createRequire(import.meta.url);
function browserTools() {
  try {
    return require("playwright");
  } catch {
    /* Existing MCP cache is another local source. */
  }
  const cache = path.join(process.env.LOCALAPPDATA ?? os.homedir(), "npm-cache", "_npx");
  for (const entry of fs.existsSync(cache) ? fs.readdirSync(cache) : []) {
    const candidate = path.join(cache, entry, "node_modules", "playwright");
    if (fs.existsSync(candidate)) return require(candidate);
  }
  throw Error("An existing Playwright installation is required (local or MCP cache).");
}
const { chromium } = browserTools();
const root = process.cwd();
const workspace =
  process.env.INTERACTION_WORKSPACE ??
  fs.mkdtempSync(path.join(os.tmpdir(), "receiptiq-interactions-"));
const evidence = path.join(root, "test-results", "app-interactions");
fs.mkdirSync(evidence, { recursive: true });
for (const name of [
  "src",
  "public",
  "package.json",
  "package-lock.json",
  "tsconfig.json",
  "next-env.d.ts",
  "next.config.ts",
  "eslint.config.mjs",
  "AGENTS.md",
]) {
  if (fs.existsSync(path.join(root, name)))
    fs.cpSync(path.join(root, name), path.join(workspace, name), { recursive: true });
}
if (!fs.existsSync(path.join(workspace, "node_modules")))
  fs.symlinkSync(
    path.join(root, "node_modules"),
    path.join(workspace, "node_modules"),
    process.platform === "win32" ? "junction" : "dir",
  );
const fixtureRoute = path.join(workspace, "src", "app", "interaction-check");
fs.mkdirSync(fixtureRoute, { recursive: true });
fs.copyFileSync(
  path.join(root, "tests", "fixtures", "app-interactions.tsx"),
  path.join(fixtureRoute, "page.tsx"),
);
const port = Number(process.env.INTERACTION_TEST_PORT ?? 3107);
const origin = "http://localhost:" + port;
const server = spawn(
  process.execPath,
  [
    path.join(root, "node_modules", "next", "dist", "bin", "next"),
    "dev",
    "--webpack",
    "--port",
    String(port),
  ],
  {
    cwd: workspace,
    windowsHide: true,
    env: {
      ...process.env,
      NEXT_PUBLIC_SUPABASE_URL: "",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "",
      SUPABASE_SERVICE_ROLE_KEY: "",
    },
    stdio: ["ignore", "pipe", "pipe"],
  },
);
const log = fs.createWriteStream(path.join(evidence, "server.log"));
server.stdout.pipe(log);
server.stderr.pipe(log);
console.log("Isolated browser workspace: " + workspace);
const errors = [],
  checks = [],
  posts = [],
  gets = [];
let browser, page;
let apiMode = "success",
  apiDelay = 0,
  failPost = true;
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(fn, message) {
  for (let i = 0; i < 80; i += 1) {
    if (await fn()) return;
    await delay(50);
  }
  throw Error(message);
}
async function check(name, action) {
  await action();
  checks.push(name);
  console.log("PASS " + name);
}
const paged = (items = []) => ({
  items,
  page: 1,
  pageSize: 20,
  total: items.length,
  totalPages: 1,
});
const summary = {
  byCurrency: [],
  totalTransactions: 0,
  filters: { currency: null, from: null, to: null },
};
const request = {
  id: "11111111-1111-4111-8111-111111111111",
  merchantId: "11111111-1111-4111-8111-111111111111",
  publicCode: "FICTIONAL-TEST",
  description: "Fictional notebook order",
  amountMinor: 12500,
  currency: "ETB",
  status: "created",
  expiresAt: null,
  createdBy: "11111111-1111-4111-8111-111111111111",
  createdAt: "2027-01-01T10:00:00Z",
  updatedAt: "2027-01-01T10:00:00Z",
};
const json = (route, data, status = 200) =>
  route.fulfill({ status, contentType: "application/json", body: JSON.stringify(data) });
try {
  for (let i = 0; i < 120; i += 1) {
    try {
      if ((await fetch(origin + "/requests")).ok) break;
    } catch {
      /* server starting */
    }
    if (i === 119) throw Error("Isolated server did not start");
    await delay(500);
  }
  try {
    browser = await chromium.launch({ headless: true });
  } catch {
    browser = await chromium.launch({
      headless: true,
      channel: process.env.INTERACTION_BROWSER_CHANNEL ?? "msedge",
    });
  }
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  page = await context.newPage();
  page.setDefaultNavigationTimeout(120000);
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource/.test(message.text()))
      errors.push(message.text());
  });
  await page.route("**/api/**", async (route) => {
    const req = route.request(),
      url = new URL(req.url());
    if (req.method() !== "GET") {
      let body;
      try {
        body = req.postDataJSON();
      } catch {
        body = "fictional attachment";
      }
      posts.push({ url: url.pathname, body });
      await delay(700);
      if (url.pathname.endsWith("evidence-upload-url"))
        return json(route, {
          signedUrl: origin + "/api/test-upload",
          objectPath: "fictional/evidence.png",
        });
      if (url.pathname.endsWith("test-upload")) return json(route, {});
      if (failPost) return json(route, { error: { message: "Controlled save failure" } }, 503);
      if (url.pathname.endsWith("submissions"))
        return json(route, {
          id: "fixture",
          status: "pending_review",
          message: "Awaiting merchant review.",
        });
      return json(route, request);
    }
    gets.push(url.pathname + url.search);
    await delay(apiDelay);
    if (apiMode === "error")
      return json(route, { error: { message: "Controlled load failure" } }, 503);
    if (url.pathname.includes("/public/payment-requests/"))
      return json(route, { ...request, merchantDisplayName: "Fictional Campus Shop" });
    if (url.pathname.includes("reports/summary")) return json(route, summary);
    if (url.pathname === "/api/payment-requests")
      return json(route, paged(apiMode === "empty" ? [] : [request]));
    return json(route, paged());
  });
  const goto = (view = "") =>
    page.goto(origin + "/interaction-check" + (view ? "?view=" + view : ""));
  const button = (name) => page.getByRole("button", { name, exact: true });
  await goto();
  await page.locator('html[data-interaction-ready="true"]').waitFor();
  await page.getByRole("heading", { name: "Interaction checks" }).waitFor();
  await check("Rapid password toggles, immediate type, keyboard and stable geometry", async () => {
    const input = page.locator("#test-password"),
      before = await input.boundingBox();
    for (let i = 0; i < 10; i += 1) {
      await button(i % 2 ? "Hide password" : "Show password").click();
      assert.equal(await input.getAttribute("type"), i % 2 ? "password" : "text");
    }
    await button("Show password").focus();
    await page.keyboard.press("Space");
    assert.equal(await input.getAttribute("type"), "text");
    assert.deepEqual(await input.boundingBox(), before);
  });
  await check("Unequal filters, rapid retargeting, keyboard snap and count resizing", async () => {
    const group = page.getByRole("group", { name: "Unequal filters" });
    const widths = await group
      .getByRole("button")
      .evaluateAll((nodes) => nodes.map((el) => el.getBoundingClientRect().width));
    assert.ok(new Set(widths).size > 2);
    for (const name of ["Pending review", "Manually confirmed", "Closed", "Pending review"])
      await group.getByRole("button", { name, exact: true }).click();
    assert.equal(
      await group
        .getByRole("button", { name: "Pending review", exact: true })
        .getAttribute("aria-pressed"),
      "true",
    );
    const layer = group.locator("[aria-hidden=true]");
    assert.notEqual(await layer.evaluate((el) => getComputedStyle(el).transitionDuration), "0s");
    await group.getByRole("button", { name: "Closed", exact: true }).focus();
    await page.keyboard.press("Space");
    assert.equal(await layer.evaluate((el) => getComputedStyle(el).transitionDuration), "0s");
    assert.notEqual(
      await group
        .getByRole("button", { name: "Closed", exact: true })
        .evaluate((el) => getComputedStyle(el).outlineStyle),
      "none",
    );
    await page.screenshot({ path: path.join(evidence, "keyboard-filter.png"), fullPage: true });
    await button("Change count").click();
    await group.getByRole("button", { name: "All 100000" }).waitFor();
    assert.ok(await layer.evaluate((el) => el.inert));
  });
  await check(
    "Search focus, typing, clear, Escape, outside blur and query preservation",
    async () => {
      const input = page.getByRole("searchbox", { name: "Search fixture" }),
        outside = button("Outside search");
      const before = await outside.boundingBox();
      await button("Search fixture").click();
      assert.ok(await input.evaluate((el) => el === document.activeElement));
      await input.fill("notebook");
      await input.press("Escape");
      assert.equal(await input.inputValue(), "notebook");
      await outside.click();
      assert.ok(await input.isVisible());
      await button("Clear search").click();
      assert.ok(await input.evaluate((el) => el === document.activeElement));
      await input.press("Escape");
      assert.ok(await button("Search fixture").evaluate((el) => el === document.activeElement));
      await page.keyboard.press("Space");
      assert.ok(await input.evaluate((el) => el === document.activeElement));
      await outside.click();
      assert.equal(await input.isVisible(), false);
      assert.deepEqual(await outside.boundingBox(), before);
    },
  );
  await page.screenshot({ path: path.join(evidence, "desktop-controls.png"), fullPage: true });
  await check(
    "Wrapped mobile filters snap between rows and narrow search stays visible",
    async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      const group = page.getByRole("group", { name: "Unequal filters" });
      const rows = await group
        .getByRole("button")
        .evaluateAll((nodes) => nodes.map((el) => el.getBoundingClientRect().top));
      assert.ok(new Set(rows).size > 1);
      await group.getByRole("button", { name: "All 100000" }).click();
      await group.getByRole("button", { name: "Closed", exact: true }).click();
      assert.equal(
        await group
          .locator("[aria-hidden=true]")
          .evaluate((el) => getComputedStyle(el).transitionDuration),
        "0s",
      );
      assert.ok(await page.getByRole("searchbox", { name: "Search fixture" }).isVisible());
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.screenshot({ path: path.join(evidence, "mobile-controls.png"), fullPage: true });
      await page.setViewportSize({ width: 1440, height: 1000 });
    },
  );
  await check(
    "Hold cancellation, partial restarts, closure, exactly once and untimed alternative",
    async () => {
      await page.clock.install();
      await page.clock.pauseAt(new Date(Date.now() + 1000));
      const open = () => button("Open hold dialog").click();
      const hold = () => button("Hold to reset demo data");
      const down = async () => {
        const box = await hold().boundingBox();
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
      };
      const count = async () => Number(await page.getByLabel("Confirmations").textContent());
      await open();
      assert.ok(
        (await button("Cancel").boundingBox()).height < 60,
        "Cancel keeps its normal control height",
      );
      await page.screenshot({ path: path.join(evidence, "hold-confirmation.png"), fullPage: true });
      for (let i = 0; i < 3; i += 1) {
        await down();
        await page.clock.runFor(1500);
        await page.mouse.up();
      }
      assert.equal(await count(), 0);
      await down();
      await page.mouse.move(1, 1);
      await page.clock.runFor(2100);
      await page.mouse.up();
      assert.equal(await count(), 0);
      await down();
      await hold().dispatchEvent("pointercancel");
      await page.clock.runFor(2100);
      await page.mouse.up();
      assert.equal(await count(), 0);
      await down();
      await hold().dispatchEvent("lostpointercapture");
      await page.clock.runFor(2100);
      await page.mouse.up();
      assert.equal(await count(), 0);
      await down();
      await page.evaluate(() => window.dispatchEvent(new Event("blur")));
      await page.clock.runFor(2100);
      await page.mouse.up();
      assert.equal(await count(), 0);
      await down();
      await page.evaluate(() => {
        Object.defineProperty(document, "hidden", { configurable: true, value: true });
        document.dispatchEvent(new Event("visibilitychange"));
      });
      await page.clock.runFor(2100);
      await page.mouse.up();
      assert.equal(await count(), 0);
      await page.evaluate(() => {
        delete document.hidden;
      });
      await down();
      await page.keyboard.press("Escape");
      await page.clock.runFor(2100);
      await page.mouse.up();
      assert.equal(await count(), 0);
      await open();
      await down();
      await page.clock.runFor(1999);
      assert.equal(await count(), 0);
      await page.clock.runFor(1);
      await page.mouse.up();
      await page.clock.runFor(500);
      assert.equal(await count(), 1);
      await open();
      await button("Reset demo data without holding").focus();
      await page.keyboard.press("Enter");
      assert.equal(await count(), 2);
      await button("Open normal dialog").click();
      await button("Reset demo data").click();
      assert.equal(await count(), 3);
      await page.clock.resume();
    },
  );
  await check(
    "Loading handoff: immediate usable content, no stale actions, empty, error and retry",
    async () => {
      await button("Resolve content").click();
      await button("Use loaded record").click();
      await button("Load").click();
      assert.equal(await button("Use loaded record").count(), 0);
      await button("Resolve empty").click();
      await page.getByText("No records", { exact: true }).waitFor();
      await button("Load").click();
      await button("Resolve error").click();
      await page.getByText("Load failed. Retry available.", { exact: true }).waitFor();
      await button("Load").click();
      await button("Resolve content").click();
      await delay(250);
      assert.equal(await page.locator("[class*=outgoing]").count(), 0);
    },
  );
  await check(
    "Native form validation, stable busy footprint and static reduced-motion progress",
    async () => {
      const save = button("Save fixture"),
        before = await save.boundingBox();
      await save.click();
      assert.equal(await save.getAttribute("aria-busy"), "false");
      await page.getByLabel("Required value").fill("fictional");
      await save.click();
      const pending = button("Submitting…");
      assert.ok(await pending.isDisabled());
      assert.deepEqual(await pending.boundingBox(), before);
      await page.emulateMedia({ reducedMotion: "reduce" });
      assert.equal(
        await pending
          .locator("[class*=track] > span")
          .evaluate((el) => getComputedStyle(el).animationName),
        "none",
      );
      await button("Fail pending action").click();
      assert.ok(await save.isEnabled());
      await page.emulateMedia({ reducedMotion: "no-preference" });
    },
  );
  await check(
    "Live request page-local search and slow, empty, failed and retried loads",
    async () => {
      apiDelay = 700;
      await goto("requests");
      await button("Copy link for Fictional notebook order").waitFor();
      const before = gets.length;
      await button("Search current page by description or code").click();
      await page.getByRole("searchbox").fill("notebook");
      assert.equal(gets.length, before);
      await page.getByRole("searchbox").fill("no match");
      await page.getByText("No matching requests", { exact: true }).waitFor();
      apiMode = "empty";
      await goto("requests");
      await page.getByText("No requests yet", { exact: true }).waitFor();
      apiMode = "error";
      await goto("requests");
      await page.getByText("Controlled load failure", { exact: true }).waitFor();
      apiMode = "success";
      apiDelay = 0;
      await button("Retry").click();
      await button("Copy link for Fictional notebook order").waitFor();
      await page.locator('[class*="outgoing"]').waitFor({ state: "detached" });
      await page.screenshot({ path: path.join(evidence, "live-requests.png"), fullPage: true });
      await page.setViewportSize({ width: 390, height: 844 });
      await page.screenshot({ path: path.join(evidence, "mobile-requests.png"), fullPage: true });
      await page.setViewportSize({ width: 1440, height: 1000 });
    },
  );
  await check(
    "Transaction search submits to apply; validation and real pending state restore on failure",
    async () => {
      await goto("transactions");
      await page.getByText("No transactions yet", { exact: true }).waitFor();
      await button("Search descriptions").click();
      const before = gets.length;
      await page.getByRole("searchbox").fill("fictional");
      assert.equal(gets.length, before);
      await page.getByRole("searchbox").press("Enter");
      await until(
        () => gets.some((url) => /transactions.*(?:query|search|q)=fictional/.test(url)),
        "Transaction query was not submitted",
      );
      await button("Add transaction").first().click();
      await button("Save transaction").click();
      assert.ok(await page.locator('.form-error-banner[role="alert"]').isVisible());
      await page.locator("#tx-description").fill("Fictional supplies");
      await page.locator("#tx-amount").fill("12.50");
      await button("Save transaction").click();
      assert.ok(await button("Saving…").isDisabled());
      await page.getByText("Controlled save failure", { exact: true }).waitFor();
      assert.ok(await button("Save transaction").isEnabled());
    },
  );
  await check("Request creation preserves validation and actual pending state", async () => {
    await goto("new-request");
    await button("Create request").click();
    assert.equal(await button("Creating…").count(), 0);
    await page.locator("#description").fill("Fictional notebooks");
    await page.locator("#amount").fill("125.00");
    await button("Create request").click();
    assert.ok(await button("Creating…").isDisabled());
    await page.getByText("Controlled save failure", { exact: true }).waitFor();
    assert.ok(await button("Create request").isEnabled());
  });
  await check(
    "Payment reference uploads and submits with real stage labels and pending_review result",
    async () => {
      apiDelay = 600;
      await goto("pay");
      const submit = button("Submit payment reference");
      await submit.waitFor();
      await submit.click();
      assert.equal(await button("Submitting…").count(), 0);
      await page.locator("#pay-reference").fill("FICTIONAL-REF-01");
      await page.locator("#pay-amount").fill("125.00");
      await page.locator('input[type="file"]').setInputFiles({
        name: "fictional.png",
        mimeType: "image/png",
        buffer: Buffer.from("fictional test file"),
      });
      const before = await submit.boundingBox();
      failPost = false;
      await submit.click();
      await button("Uploading evidence…").waitFor();
      assert.ok(await button("Uploading evidence…").isDisabled());
      assert.deepEqual(await button("Uploading evidence…").boundingBox(), before);
      await page.screenshot({ path: path.join(evidence, "payment-uploading.png"), fullPage: true });
      await button("Submitting…").waitFor();
      await page.getByRole("heading", { name: "Reference submitted" }).waitFor();
      assert.ok(await page.getByText(/Awaiting merchant review/).isVisible());
      assert.equal(posts.filter((post) => post.url.endsWith("/submissions")).length, 1);
      await page.screenshot({
        path: path.join(evidence, "payment-pending-review.png"),
        fullPage: true,
      });
      failPost = true;
      apiDelay = 0;
    },
  );
  await check(
    "Dashboard, review, receipts and reports render their interaction placements",
    async () => {
      for (const view of ["dashboard", "review", "receipts", "reports"]) {
        await goto(view);
        await page.getByRole("heading", { level: 1 }).waitFor();
        await delay(300);
        assert.equal(await page.locator('[aria-busy="true"]').count(), 0);
      }
    },
  );
  await check("Fresh demo request filters/search and reset hold placement", async () => {
    await page.goto(origin + "/requests");
    await page.getByRole("group", { name: "Filter requests by status" }).waitFor();
    await button("Search by description, code or customer").click();
    await page.getByRole("searchbox").fill("fictional no match");
    await page.getByText("No matching requests", { exact: true }).waitFor();
    await page.goto(origin + "/");
    await button("Reset demo data").click();
    await button("Hold to reset demo data").waitFor();
    await button("Cancel").click();
  });
  const touch = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    hasTouch: true,
    isMobile: true,
    reducedMotion: "reduce",
  });
  const touchPage = await touch.newPage();
  await touchPage.goto(origin + "/interaction-check");
  await check("Wide touch layout shows full search and reduced-motion controls", async () => {
    await touchPage.getByRole("searchbox", { name: "Search fixture" }).waitFor();
    assert.equal(
      await touchPage.getByRole("button", { name: "Search fixture", exact: true }).isVisible(),
      false,
    );
    await touchPage.getByRole("button", { name: "Show password", exact: true }).tap();
    assert.equal(await touchPage.locator("#test-password").getAttribute("type"), "text");
  });
  await touch.close();
  assert.deepEqual(errors, [], "Browser console or hydration errors");
  fs.writeFileSync(
    path.join(evidence, "results.json"),
    JSON.stringify({ checks, errors, workspace, posts, gets }, null, 2),
  );
  console.log("Browser checks passed: " + checks.length + ". Evidence: " + evidence);
} catch (error) {
  if (page)
    await page
      .screenshot({ path: path.join(evidence, "failure.png"), fullPage: true })
      .catch(() => {});
  fs.writeFileSync(
    path.join(evidence, "results.json"),
    JSON.stringify({ checks, errors, workspace, failure: String(error), posts, gets }, null, 2),
  );
  throw error;
} finally {
  await browser?.close();
  // Only stop this script's child. Existing development servers are untouched.
  server.kill();
  log.end();
  console.log("Retained isolated checkout for build verification: " + workspace);
}
