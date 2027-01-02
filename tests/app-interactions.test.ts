import assert from "node:assert/strict";
import { test } from "node:test";
import { createHoldConfirmation, HOLD_DURATION_MS } from "../src/components/ui/hold-confirmation";

test("hold confirmation requires two continuous seconds and completes once", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let calls = 0;
  const hold = createHoldConfirmation(() => {
    calls += 1;
  });
  assert.equal(hold.start(), true);
  assert.equal(hold.start(), false, "repeated keydown cannot restart or multiply timers");
  t.mock.timers.tick(HOLD_DURATION_MS - 1);
  assert.equal(calls, 0);
  t.mock.timers.tick(1);
  assert.equal(calls, 1);
  hold.cancel();
  hold.complete();
  assert.equal(hold.start(), false);
  t.mock.timers.tick(HOLD_DURATION_MS);
  assert.equal(calls, 1, "release, synthetic activation and alternate activation cannot repeat");
});

test("each cancelled partial hold starts over from zero", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let calls = 0;
  const hold = createHoldConfirmation(() => {
    calls += 1;
  });
  for (let index = 0; index < 4; index += 1) {
    hold.start();
    t.mock.timers.tick(1600);
    hold.cancel();
  }
  hold.start();
  t.mock.timers.tick(1999);
  assert.equal(calls, 0);
  t.mock.timers.tick(1);
  assert.equal(calls, 1);
});

test("cancellation invalidates a timer callback that was already queued", () => {
  const queued: Array<() => void> = [];
  let calls = 0;
  const hold = createHoldConfirmation(
    () => {
      calls += 1;
    },
    {
      schedule: (callback) => {
        queued.push(callback);
        return queued.length as unknown as ReturnType<typeof setTimeout>;
      },
      clear: () => undefined,
    },
  );
  hold.start();
  hold.cancel();
  hold.start();
  const first = queued.at(0);
  const second = queued.at(1);
  assert.ok(first && second);
  first();
  assert.equal(calls, 0);
  second();
  second();
  assert.equal(calls, 1);
});

test("the untimed alternative invalidates an ongoing hold", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let calls = 0;
  const hold = createHoldConfirmation(() => {
    calls += 1;
  });
  hold.start();
  t.mock.timers.tick(500);
  hold.complete();
  assert.equal(calls, 1);
  t.mock.timers.tick(5000);
  assert.equal(calls, 1);
});

test("cleanup cancels a hold without calling the action", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let calls = 0;
  const hold = createHoldConfirmation(() => {
    calls += 1;
  });
  hold.start();
  hold.cancel();
  hold.cancel();
  t.mock.timers.tick(5000);
  assert.equal(calls, 0);
});
