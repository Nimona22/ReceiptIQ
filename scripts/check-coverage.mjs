import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";

// c8 supplies source-mapped Istanbul data. Missing reports must fail closed.
const config = JSON.parse(readFileSync(".c8rc.json", "utf8"));
const report = JSON.parse(readFileSync("coverage/coverage-final.json", "utf8"));
const normalize = (file) => file.split(path.sep).join("/");
const files = new Map(
  Object.entries(report).map(([file, coverage]) => [
    normalize(path.relative(process.cwd(), file)),
    coverage,
  ]),
);
let failed = false;
const check = (name, covered, total, minimum) => {
  const percent = total === 0 ? 100 : (100 * covered) / total;
  console.log(
    name +
      ": " +
      covered +
      "/" +
      total +
      " (" +
      percent.toFixed(2) +
      "%, minimum " +
      minimum +
      "%)",
  );
  if (percent < minimum) failed = true;
};

// Establish a separate payment-domain branch floor, in addition to c8's core floor.
let branches = 0;
let coveredBranches = 0;
for (const [file, coverage] of files) {
  if (!file.startsWith("src/lib/payments/")) continue;
  for (const counts of Object.values(coverage.b)) {
    branches += counts.length;
    coveredBranches += counts.filter((count) => count > 0).length;
  }
}
if (branches === 0) throw new Error("Payment branch coverage is missing.");
check("Payment branches", coveredBranches, branches, 75);

const git = (...args) =>
  execFileSync("git", args, { encoding: "utf8", stdio: "pipe", maxBuffer: 10 * 1024 * 1024 });
// CI supplies the PR/merge-group/push base. Local checks compare the working tree to HEAD.
const base = process.env.COVERAGE_BASE_REF || "HEAD";
git("rev-parse", "--verify", base + "^{commit}");
// Formatting changes line positions without adding behavior. Compare syntax trees,
// retaining identifiers/literals/operators but ignoring trivia and parentheses.
const syntax = (file, source) => {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const result = [];
  const visit = (node) => {
    if (ts.isParenthesizedExpression(node)) return visit(node.expression);
    result.push(node.kind);
    if (ts.isIdentifier(node)) result.push(String(node.escapedText));
    else if (ts.isLiteralExpression(node) || ts.isTemplateLiteralToken(node))
      result.push(node.text);
    ts.forEachChild(node, visit);
    result.push(-1);
  };
  visit(tree);
  return JSON.stringify(result);
};
const diff = git("diff", "--no-ext-diff", "--no-renames", "--unified=0", base, "--", "src/lib");
const changes = new Map();
let current;
for (const line of diff.split("\n")) {
  if (line.startsWith("+++ b/")) {
    current = line.slice(6).trim();
    changes.set(current, new Set());
  }
  const hunk = /^@@ .* \+(\d+)(?:,(\d+))? @@/.exec(line);
  if (!hunk || !current) continue;
  const start = Number(hunk[1]);
  const count = hunk[2] === undefined ? 1 : Number(hunk[2]);
  for (let n = start; n < start + count; n++) changes.get(current).add(n);
}
for (const file of git("ls-files", "--others", "--exclude-standard", "src/lib")
  .trim()
  .split("\n")
  .filter(Boolean)) {
  changes.set(
    file,
    new Set(
      readFileSync(file, "utf8")
        .split("\n")
        .map((_, index) => index + 1),
    ),
  );
}
let changed = 0;
let coveredChanged = 0;
for (const [file, lines] of changes) {
  if (!file.endsWith(".ts") || config.exclude.includes(file)) continue;
  let previous;
  try {
    previous = git("show", base + ":" + file);
  } catch {
    // New core modules have no previous version and must supply coverage.
  }
  if (previous !== undefined && syntax(file, previous) === syntax(file, readFileSync(file, "utf8")))
    continue;
  const coverage = files.get(file);
  if (!coverage) throw new Error("No coverage data for changed core module: " + file);
  // Same line aggregation as Istanbul: maximum count for statements starting on a line.
  const hits = new Map();
  for (const [id, statement] of Object.entries(coverage.statementMap)) {
    const line = statement.start.line;
    hits.set(line, Math.max(hits.get(line) ?? 0, coverage.s[id]));
  }
  for (const line of lines) {
    if (!hits.has(line)) continue;
    changed++;
    if (hits.get(line) > 0) coveredChanged++;
  }
}
check("Changed core lines", coveredChanged, changed, 90);
if (process.env.GITHUB_STEP_SUMMARY) {
  const { appendFileSync } = await import("node:fs");
  appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    "Coverage reports are attached as the coverage artifact. Core minimum: 90% lines/statements, 85% functions, 70% branches; payment branches: 75%; changed core lines: 90%.\n",
  );
}
if (failed) process.exitCode = 1;
