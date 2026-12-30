import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

// This test writes fictional rows only to a disposable local Supabase database.
const databaseUrl =
  process.env.RECEIPTIQ_TEST_DATABASE_URL ||
  "postgresql://postgres:postgres@127.0.0.1:24322/postgres";
const target = new URL(databaseUrl);
assert.ok(
  ["localhost", "127.0.0.1", "[::1]"].includes(target.hostname),
  "Concurrency tests require a loopback database",
);
assert.ok(["54322", "24322"].includes(target.port), "Use a disposable Supabase test port");
const prefix = "receiptiq-race-" + randomUUID();
const owner = randomUUID();
const args = [
  "--no-psqlrc",
  "--quiet",
  "--tuples-only",
  "--no-align",
  "--set",
  "ON_ERROR_STOP=1",
  "--dbname",
  databaseUrl,
];
function start(name) {
  const child = spawn("psql", args, {
    env: { ...process.env, PGAPPNAME: name },
    stdio: ["pipe", "pipe", "pipe"],
  });
  const result = new Promise((resolve, reject) => {
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (data) => {
      stdout += data;
    });
    child.stderr.on("data", (data) => {
      stderr += data;
    });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout: stdout.trim(), stderr }));
  });
  return { child, result };
}
function run(sql, name = prefix + "-control") {
  const process = start(name);
  process.child.stdin.end("set statement_timeout = '15s';\n" + sql);
  return process.result;
}
async function query(sql) {
  const result = await run(sql);
  assert.equal(result.code, 0, result.stderr);
  return result.stdout;
}
async function race(requestId, statements) {
  const lock = start(prefix + "-lock");
  let ready = false;
  lock.child.stdout.on("data", (data) => {
    if (String(data).includes("locked")) ready = true;
  });
  lock.child.stdin.write(
    "begin; set local statement_timeout = '15s'; select id from public.payment_requests where id = '" +
      requestId +
      "' for update; select 'locked';\n",
  );
  const workers = [];
  try {
    for (let attempts = 0; !ready && attempts < 100; attempts++) await delay(50);
    assert.ok(ready, "Coordinator did not obtain request row lock");
    for (let i = 0; i < statements.length; i++)
      workers.push(run(statements[i], prefix + "-worker-" + i));
    let waiting = 0;
    for (let attempts = 0; waiting < statements.length && attempts < 100; attempts++) {
      waiting = Number(
        await query(
          "select count(*) from pg_stat_activity where application_name like '" +
            prefix +
            "-worker-%' and wait_event_type = 'Lock'",
        ),
      );
      if (waiting < statements.length) await delay(50);
    }
    assert.equal(
      waiting,
      statements.length,
      "Workers must overlap while blocked on the same request",
    );
  } finally {
    lock.child.stdin.end("rollback;\n");
    const released = await lock.result;
    assert.equal(released.code, 0, released.stderr);
  }
  return Promise.all(workers);
}

const request = JSON.parse(
  await query(
    "insert into auth.users (id, email) values ('" +
      owner +
      "', '" +
      owner +
      "@example.test');\n" +
      "insert into public.profiles (id) values ('" +
      owner +
      "');\n" +
      "with shop as (insert into public.merchants (owner_user_id, display_name) values ('" +
      owner +
      "', 'Fictional concurrency shop') returning id), request as (insert into public.payment_requests (merchant_id, description, amount_minor, currency, created_by) select id, 'Fictional sale', 12501, 'ETB', '" +
      owner +
      "' from shop returning id, public_code, merchant_id) select row_to_json(request) from request;",
  ),
);
const submit =
  "begin; set local role anon; select row_to_json(s) from public.submit_payment_reference('" +
  request.public_code +
  "', 'Fictional', '" +
  prefix +
  "', 12501, 'ETB', null, 'same-retry-key') s; commit;";
const submissions = await race(request.id, [submit, submit]);
for (const result of submissions) assert.equal(result.code, 0, result.stderr);
const first = JSON.parse(submissions[0].stdout);
const second = JSON.parse(submissions[1].stdout);
assert.equal(
  first.submission_id,
  second.submission_id,
  "Concurrent retries must return one submission",
);
assert.equal(first.status, "pending_review");
assert.equal(
  await query(
    "select count(*) from public.transactions where merchant_id = '" + request.merchant_id + "'",
  ),
  "0",
);

const review =
  'begin; set local role authenticated; set local "request.jwt.claim.sub" = \'' +
  owner +
  "'; select row_to_json(r) from public.review_payment_submission('" +
  first.submission_id +
  "', 'manually_confirmed', null) r; commit;";
const reviews = await race(request.id, [review, review]);
assert.equal(
  reviews.filter((result) => result.code === 0).length,
  1,
  "Exactly one concurrent review may succeed",
);
const rejected = reviews.find((result) => result.code !== 0);
assert.match(rejected.stderr, /already been reviewed|invalid state transition|not open/i);
const totals = JSON.parse(
  await query(
    "select row_to_json(t) from (select count(*)::int as count, sum(amount_minor)::text as amount, bool_and(source = 'manual' and currency = 'ETB') as manual from public.transactions where merchant_id = '" +
      request.merchant_id +
      "') t",
  ),
);
assert.deepEqual(totals, { count: 1, amount: "12501", manual: true });
assert.equal(
  await query(
    "select count(*) from public.payment_submissions where payment_request_id = '" +
      request.id +
      "'",
  ),
  "1",
);
assert.equal(
  await query(
    "select count(*) from public.audit_events where entity_id = '" +
      first.submission_id +
      "' and action = 'payment_submission.manually_confirmed'",
  ),
  "1",
);
console.log(
  "Concurrent submissions and reviews passed: one pending submission, one manual income of exactly ETB 125.01, one review audit event.",
);
