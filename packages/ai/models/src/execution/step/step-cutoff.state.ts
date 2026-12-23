// When one step must stop: a caller abort or its deadline, and how long a stopped call is still waited for.
import type { Cause, LaneNativeResult, Sent } from './step-result.types.js';

export class StepCutoff {
  /** One stop signal for a caller abort or the deadline. */
  readonly stop: AbortSignal;
  private readonly expiry = new AbortController();
  private readonly timer: ReturnType<typeof setTimeout>;

  constructor(
    private readonly caller: AbortSignal,
    private readonly deadlineAt: number,
  ) {
    this.timer = setTimeout(() => {
      this.expiry.abort();
    }, deadlineAt - Date.now());
    this.stop = AbortSignal.any([caller, this.expiry.signal]);
  }

  clear(): void {
    clearTimeout(this.timer);
  }

  /** Why the step must stop now; a caller abort wins. */
  causeNow(): Cause | undefined {
    if (this.caller.aborted) {
      return 'caller-abort';
    }
    return this.expiry.signal.aborted || Date.now() >= this.deadlineAt
      ? 'deadline-exhausted'
      : undefined;
  }

  /** Waits for the call; once the step is told to stop, at most `cleanupMs` more, after which the call is hung. */
  async waitFor<Msg, Obj>(
    work: Promise<LaneNativeResult<Msg, Obj>>,
    cleanupMs: number,
  ): Promise<Sent<Msg, Obj> | 'hung'> {
    const call = work.then(
      (native): Sent<Msg, Obj> => ({ threw: false, native }),
      (): Sent<Msg, Obj> => ({ threw: true }),
    );
    let onStop = (): void => undefined;
    const stopped = new Promise<'stopped'>((resolve) => {
      onStop = () => {
        resolve('stopped');
      };
      if (this.stop.aborted) {
        onStop();
      } else {
        this.stop.addEventListener('abort', onStop, { once: true });
      }
    });
    try {
      const first = await Promise.race([call, stopped]);
      return first === 'stopped'
        ? await this.withinGrace(call, cleanupMs)
        : first;
    } finally {
      this.stop.removeEventListener('abort', onStop);
    }
  }

  private async withinGrace<T>(
    call: Promise<T>,
    cleanupMs: number,
  ): Promise<T | 'hung'> {
    let grace: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        call,
        new Promise<'hung'>((resolve) => {
          grace = setTimeout(() => {
            resolve('hung');
          }, cleanupMs);
        }),
      ]);
    } finally {
      clearTimeout(grace);
    }
  }
}
