import assert from "node:assert/strict";
import { spawnSync, execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { it } from "node:test";

const root = fileURLToPath(new URL("../", import.meta.url));
function fixture(t) {
  const directory = mkdtempSync(path.join(tmpdir(), "receiptiq-quality-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const write = (file, content) => {
    mkdirSync(path.dirname(path.join(directory, file)), { recursive: true });
    writeFileSync(path.join(directory, file), content);
  };
  const run = (script, env = {}) =>
    spawnSync(process.execPath, [path.join(root, "scripts", script)], {
      cwd: directory,
      encoding: "utf8",
      env: { ...process.env, COVERAGE_BASE_REF: "HEAD", ...env },
    });
  return { directory, write, run };
}

function coverageFixture(t) {
  const f = fixture(t);
  const git = (...args) => execFileSync("git", args, { cwd: f.directory, stdio: "pipe" });
  git("init", "--quiet");
  const file = "src/lib/payments/example.ts";
  f.write(file, "export const value = 1;\n");
  git("add", ".");
  git(
    "-c",
    "user.name=ReceiptIQ tests",
    "-c",
    "user.email=tests@example.test",
    "-c",
    "commit.gpgsign=false",
    "commit",
    "--quiet",
    "-m",
    "Fixture",
  );
  f.write(".c8rc.json", JSON.stringify({ exclude: [] }));
  const report = (hits, branches = [1, 1, 1, 0]) =>
    f.write(
      "coverage/coverage-final.json",
      JSON.stringify({
        [path.join(f.directory, file)]: {
          statementMap: { 0: { start: { line: 1, column: 0 }, end: { line: 1, column: 23 } } },
          s: { 0: hits },
          b: { 0: branches },
        },
      }),
    );
  return { ...f, file, report };
}

it("coverage gate accepts covered changes and rejects uncovered changes", (t) => {
  const f = coverageFixture(t);
  f.write(f.file, "export const value = 2;\n");
  f.report(1);
  assert.equal(f.run("check-coverage.mjs").status, 0);
  f.report(0);
  const failed = f.run("check-coverage.mjs");
  assert.equal(failed.status, 1);
  assert.match(failed.stdout, /Changed core lines: 0\/1/);
});

it("coverage gate rejects missing reports, missing payment coverage and invalid base refs", (t) => {
  const f = coverageFixture(t);
  assert.notEqual(f.run("check-coverage.mjs").status, 0);
  f.report(1, []);
  assert.match(f.run("check-coverage.mjs").stderr, /Payment branch coverage is missing/);
  f.report(1);
  assert.notEqual(f.run("check-coverage.mjs", { COVERAGE_BASE_REF: "nonexistent-ref" }).status, 0);
});

it("coverage gate ignores formatting-only changes while enforcing behavioral changes", (t) => {
  const f = coverageFixture(t);
  f.report(0);
  f.write(f.file, "export const value =\n  (1);\n");
  assert.equal(f.run("check-coverage.mjs").status, 0);
  f.write(f.file, "export const value =\n  (2);\n");
  assert.equal(f.run("check-coverage.mjs").status, 1);
});

it("coverage gate rejects a new core module absent from the report and payment branch regression", (t) => {
  const f = coverageFixture(t);
  f.report(1, [1, 0]);
  assert.equal(f.run("check-coverage.mjs").status, 1);
  f.report(1);
  f.write("src/lib/payments/new-module.ts", "export const untested = 1;\n");
  assert.match(f.run("check-coverage.mjs").stderr, /No coverage data for changed core module/);
});

it("security gate rejects exposed private configuration, logging and unsafe workflow permissions", (t) => {
  const f = fixture(t);
  f.write("src/example.ts", 'import "server-only";\nconst key = process.env.AI_API_KEY;\n');
  f.write(".github/workflows/ci.yml", "permissions:\n  contents: read\njobs: {}\n");
  assert.equal(f.run("check-security.mjs").status, 0);
  f.write(
    "src/example.ts",
    "const key = process.env.AI_API_KEY;\nconsole.log(key);\nconst leaked = process.env.NEXT_PUBLIC_AI_API_KEY;\n",
  );
  const failed = f.run("check-security.mjs");
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /private configuration requires/);
  assert.match(failed.stderr, /direct console logging/);
  assert.match(failed.stderr, /unapproved browser environment/);
  f.write(
    ".github/workflows/ci.yml",
    "permissions: write-all\njobs:\n  bad:\n    steps:\n      - uses: actions/checkout@main\n",
  );
  const workflow = f.run("check-security.mjs");
  assert.match(workflow.stderr, /workflow permissions/);
  assert.match(workflow.stderr, /actions must be pinned/);
  assert.match(workflow.stderr, /disable persisted credentials/);
  assert.match(workflow.stderr, /needs a timeout/);
});

it("staged secret scan blocks env files and hardcoded secrets while allowing placeholders", (t) => {
  const f = fixture(t);
  const git = (...args) => execFileSync("git", args, { cwd: f.directory, stdio: "pipe" });
  git("init", "--quiet");
  f.write("src/ok.ts", 'export const note = "hello";\n');
  f.write(".env.example", "SUPABASE_SECRET_KEY=your-secret-key\n");
  git("add", ".");
  assert.equal(f.run("check-staged-secrets.mjs", { SKIP_GITLEAKS: "1" }).status, 0);

  f.write(".env.local", "SUPABASE_SECRET_KEY=example\n");
  git("add", "-f", ".env.local");
  const envFail = f.run("check-staged-secrets.mjs", { SKIP_GITLEAKS: "1" });
  assert.equal(envFail.status, 1);
  assert.match(envFail.stderr, /blocked sensitive\/env file/);
  git("reset", "HEAD", "--", ".env.local");

  const fakeSecret = "sb_secret_" + "AbCdEfGhIjKlMnOpQrStUvWxYz";
  f.write("src/leak.ts", `export const k = "${fakeSecret}";\n`);
  git("add", "src/leak.ts");
  const secretFail = f.run("check-staged-secrets.mjs", { SKIP_GITLEAKS: "1" });
  assert.equal(secretFail.status, 1);
  assert.match(secretFail.stderr, /Supabase secret key/);
  assert.doesNotMatch(secretFail.stderr, new RegExp(fakeSecret));
});
