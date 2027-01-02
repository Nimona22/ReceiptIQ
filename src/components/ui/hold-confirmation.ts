export const HOLD_DURATION_MS = 2000;

type Timer = ReturnType<typeof setTimeout>;
type Scheduler = {
  schedule: (callback: () => void, delay: number) => Timer;
  clear: (timer: Timer) => void;
};

/** One continuous hold; cancellation invalidates even an already queued callback. */
export function createHoldConfirmation(
  confirm: () => void,
  scheduler: Scheduler = { schedule: setTimeout, clear: clearTimeout },
) {
  let timer: Timer | undefined;
  let generation = 0;
  let completed = false;
  function cancel() {
    generation += 1;
    if (timer !== undefined) scheduler.clear(timer);
    timer = undefined;
  }
  function complete() {
    if (completed) return;
    cancel();
    completed = true;
    confirm();
  }
  return {
    cancel,
    complete,
    start() {
      if (completed || timer !== undefined) return false;
      const current = ++generation;
      timer = scheduler.schedule(() => {
        if (generation === current) complete();
      }, HOLD_DURATION_MS);
      return true;
    },
  };
}
