import { execFileSync, spawnSync } from "node:child_process";

const BLOCKED_FILE_PATTERNS = [
  /(?:^|\/)\.env(?:\.(?!example$|sample$|template$).*)?$/i,
  /(?:^|\/).*\.(?:pem|key|p12|pfx)$/i,
  /(?:^|\/)id_(?:rsa|dsa|ecdsa|ed25519)(?:\.pub)?$/i,
];

const PLACEHOLDER_RE =
  /^(?:your[-_]|example|placeholder|changeme|dummy|redacted|fake|mock|test[-_]secret|<[^>]+>|\$\{\{)/i;

const SECRET_PATTERNS = [
  {
    name: "Private key block",
    regex: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/,
  },
  {
    name: "Supabase secret key",
    regex: /\bsb_secret_[A-Za-z0-9_-]{16,}\b/,
  },
  {
    name: "GitHub token",
    regex: /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{22,})\b/,
  },
  {
    name: "AWS access key ID",
    regex: /\bAKIA[0-9A-Z]{16}\b/,
  },
  {
    name: "Stripe live key",
    regex: /\b(?:sk|rk)_live_[0-9A-Za-z]{16,}\b/,
  },
  {
    name: "OpenAI-style API key",
    regex: /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{24,}\b/,
  },
  {
    name: "Slack token",
    regex: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/,
  },
  {
    name: "Google API key",
    regex: /\bAIza[0-9A-Za-z_-]{35}\b/,
  },
  {
    name: "Database URL with credentials",
    regex: /postgres(?:ql)?:\/\/[^:\s"']+:([^@\s"']{6,})@(?!127\.0\.0\.1\b|localhost\b)[^\s"']+/i,
    validate: (match) => !PLACEHOLDER_RE.test(match[1] ?? ""),
  },
  {
    name: "Hardcoded sensitive credential assignment",
    regex:
      /\b(?:SUPABASE_SECRET_KEY|SUPABASE_SERVICE_ROLE_KEY|AI_API_KEY|PAYMENT_PROVIDER_WEBHOOK_SECRET)\s*[:=]\s*["']([^"'\s]{12,})["']/,
    validate: (match) => !PLACEHOLDER_RE.test(match[1] ?? ""),
  },
];

function getStagedFiles() {
  const output = execFileSync(
    "git",
    ["diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z"],
    { encoding: "utf8" },
  );
  return output.split("\0").filter(Boolean);
}

function getStagedDiff() {
  return execFileSync(
    "git",
    ["diff", "--cached", "--unified=0", "--no-color", "--diff-filter=ACMR"],
    { encoding: "utf8", maxBuffer: 20 * 1024 * 1024 },
  );
}

function runOptionalGitleaks() {
  if (process.env.SKIP_GITLEAKS === "1") return;
  const check = spawnSync("gitleaks", ["version"], { encoding: "utf8" });
  if (check.error || check.status !== 0) return;

  const result = spawnSync("gitleaks", ["git", "--staged", "--redact", "--no-banner"], {
    stdio: "inherit",
  });
  if (result.status !== 0) {
    process.exitCode = 1;
  }
}

function scanStagedFiles() {
  const findings = [];
  const files = getStagedFiles();
  for (const file of files) {
    if (BLOCKED_FILE_PATTERNS.some((pattern) => pattern.test(file))) {
      findings.push(`${file}: blocked sensitive/env file cannot be committed`);
    }
  }

  const diff = getStagedDiff();
  let currentFile = "<unknown>";
  let currentLine = 0;

  for (const line of diff.split(/\r?\n/)) {
    if (line.startsWith("+++ b/")) {
      currentFile = line.slice(6);
      continue;
    }
    if (line.startsWith("@@ ")) {
      const hunk = /\+(\d+)/.exec(line);
      currentLine = hunk ? Number.parseInt(hunk[1], 10) - 1 : 0;
      continue;
    }
    if (!line.startsWith("+") || line.startsWith("+++")) continue;

    currentLine += 1;
    const content = line.slice(1);
    if (content.includes("secret-scan:allow")) continue;

    for (const rule of SECRET_PATTERNS) {
      const match = rule.regex.exec(content);
      if (!match) continue;
      if (rule.validate && !rule.validate(match)) continue;
      findings.push(`${currentFile}:${currentLine}: possible ${rule.name} (redacted)`);
    }
  }

  return findings;
}

const findings = scanStagedFiles();
if (findings.length > 0) {
  console.error("Pre-commit secret scan failed:");
  console.error(findings.join("\n"));
  process.exitCode = 1;
} else {
  runOptionalGitleaks();
  if (!process.exitCode) {
    console.log("Pre-commit secret scan passed: no staged secrets or blocked files.");
  }
}
