import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { parseDocument } from "yaml";

const filesIn = (directory) =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? filesIn(file) : [file];
  });
const errors = [];
const allowedPublicEnv = new Set([
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "NEXT_PUBLIC_APP_URL",
]);
for (const file of filesIn("src").filter((file) => /\.tsx?$/.test(file))) {
  const source = readFileSync(file, "utf8");
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  let privateEnv = false;
  const inspect = (node) => {
    const env =
      ts.isPropertyAccessExpression(node) && node.expression.getText(tree) === "process.env"
        ? node.name.text
        : ts.isElementAccessExpression(node) &&
            node.expression.getText(tree) === "process.env" &&
            node.argumentExpression &&
            ts.isStringLiteral(node.argumentExpression)
          ? node.argumentExpression.text
          : null;
    if (env?.startsWith("NEXT_PUBLIC_") && !allowedPublicEnv.has(env)) {
      errors.push(file + ": unapproved browser environment variable " + env);
    }
    if (env && !env.startsWith("NEXT_PUBLIC_") && env !== "NODE_ENV") privateEnv = true;
    // Application logs must go through a future reviewed redaction adapter.
    if (ts.isCallExpression(node) && /^console\./.test(node.expression.getText(tree))) {
      errors.push(file + ": direct console logging can expose sensitive data");
    }
    ts.forEachChild(node, inspect);
  };
  inspect(tree);
  const serverOnly = tree.statements.some(
    (node) => ts.isImportDeclaration(node) && node.moduleSpecifier.text === "server-only",
  );
  if (privateEnv && !serverOnly)
    errors.push(file + ": private configuration requires import server-only");
}

// Keep checks on fork/PR code read-only. actionlint separately checks workflow semantics.
for (const file of filesIn(".github/workflows").filter((file) => /\.ya?ml$/.test(file))) {
  const document = parseDocument(readFileSync(file, "utf8"), { uniqueKeys: true });
  if (document.errors.length) {
    errors.push(file + ": " + document.errors.map((error) => error.message).join(", "));
    continue;
  }
  const workflow = document.toJS();
  if (JSON.stringify(workflow.permissions) !== JSON.stringify({ contents: "read" })) {
    errors.push(file + ": workflow permissions must be contents: read");
  }
  if (Object.hasOwn(workflow.on ?? {}, "pull_request_target"))
    errors.push(file + ": pull_request_target is prohibited");
  for (const [name, job] of Object.entries(workflow.jobs ?? {})) {
    if (job.permissions) errors.push(file + ": " + name + " cannot override read-only permissions");
    if (!job["timeout-minutes"]) errors.push(file + ": " + name + " needs a timeout");
    for (const step of job.steps ?? []) {
      if (
        step.uses &&
        !/^(?:\.\/|docker:.*@sha256:[a-f0-9]{64}$|[^@]+@[a-f0-9]{40}$)/.test(step.uses)
      ) {
        errors.push(file + ": actions must be pinned to a full commit SHA: " + step.uses);
      }
      if (
        step.uses?.startsWith("actions/checkout@") &&
        step.with?.["persist-credentials"] !== false
      ) {
        errors.push(file + ": checkout must disable persisted credentials");
      }
      if (
        step.run &&
        /\$\{\{\s*github\.event\.(pull_request\.(title|body|head\.ref)|issue\.|comment\.)/.test(
          step.run,
        )
      ) {
        errors.push(file + ": untrusted event fields must enter shell commands through env");
      }
    }
  }
}
if (errors.length) {
  console.error(errors.join("\n"));
  process.exitCode = 1;
} else {
  console.log(
    "Security policy passed: server-only configuration, application logging and workflow permissions/pins.",
  );
}
