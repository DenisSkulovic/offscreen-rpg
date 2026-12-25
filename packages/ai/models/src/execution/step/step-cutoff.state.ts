import type { Cause, NativeResult, Sent } from './step-result.types.js';

/** When one step must stop, and how long a stopped call is still waited for (MOD-16, MOD-30, MOD-56). */
export class StepCutoffState {
  /** One stop signal for a caller abort or the deadline. */
  readonly stop: AbortSignal;
  private readonly expiry = new AbortController();
  private readonly timer: ReturnType<typeof setTimeout>;

  constructor(
    private readonly caller: AbortSignal,
    private readonly deadlineAt: number,
    private readonly clock: () => Date,
  ) {
    this.timer = setTimeout(() => {
      this.expiry.abort();
    }, deadlineAt - clock().getTime());
    this.stop = AbortSignal.any([caller, this.expiry.signal]);
  }

  clear(): void {
    clearTimeout(this.timer);
  }

  /** Why the step must stop now; a caller abort wins (MOD-112). */
  causeNow(): Cause | undefined {
    if (this.caller.aborted) {
      return 'caller_abort';
    }
    return this.expiry.signal.aborted ||
      this.clock().getTime() >= this.deadlineAt
      ? 'deadline_exhausted'
      : undefined;
  }

  /** Waits for the call; once the step is told to stop, at most `cleanupMs` more, after which the call is hung (MOD-30). */
  async waitFor(
    work: Promise<NativeResult>,
    cleanupMs: number,
  ): Promise<Sent | 'hung'> {
    const call = work.then(
      (native): Sent => ({ threw: false, native }),
      (): Sent => ({ threw: true }),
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
