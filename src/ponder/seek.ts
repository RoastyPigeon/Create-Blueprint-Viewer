// Number of committed steps, excluding trailing narration with no side effects.
// Crossing a label or backing up within the same pause needs no UI actions.
export function committed(steps: readonly { read?: boolean }[], index: number, applied: boolean) {
  let count = index + Number(applied);
  while (count && steps[count - 1].read) count--;
  return count;
}

// One writer owns the workspace. A newer seek can supersede an in-flight
// action, but must never race it (e.g. undoing an unfinished belt placement).
export function scrubber(
  steps: readonly { read?: boolean }[],
  rewind: () => Promise<void>,
  perform: (index: number) => Promise<boolean>
) {
  let request: { time: number; paused: boolean } | undefined;
  return {
    get requested() {
      return request;
    },
    cancel() {
      request = undefined;
    },
    seek(time: number, paused: boolean) {
      request = { time, paused };
    },
    async flush(
      index: number,
      acted: boolean,
      locate: (time: number) => { index: number; applied: boolean }
    ) {
      let done = committed(steps, index, acted);
      while (request) {
        const goal = request;
        request = undefined;
        const target = locate(goal.time);
        const count = committed(steps, target.index, target.applied);
        if (done > count) {
          await rewind();
          done = 0;
        }
        while (!request && done < count) {
          if (!steps[done].read && !(await perform(done))) {
            return { ...goal, index: done, applied: false, error: true };
          }
          done++;
        }
        if (!request) return { ...goal, index: target.index, applied: target.applied, error: false };
      }
    },
  };
}
