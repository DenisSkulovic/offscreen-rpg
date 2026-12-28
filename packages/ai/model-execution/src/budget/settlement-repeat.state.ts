import { toRepeatEnd, toRepeatWait } from './settlement-repeat.rules.js';

/** How often a settlement is tried again, at least, once nothing is waited for any more (MEX-214). */
const TRIES_AFTER_ABORT = 4;

/**
 * The tries of one settlement: when they end, how long each wait is, and the abort that ends them.
 * It waits with a timer alone, so the heartbeats of the process go on.
 */
export class SettlementRepeatState {
  private until: number | undefined;
  private waits = 0;
  private over = false;

  constructor(
    private readonly clock: () => Date,
    private readonly deadline: number,
    private readonly signal: AbortSignal,
  ) {}

  /** Waits before one more try; false when none is to follow (MEX-211, MEX-212, MEX-214). */
  async waitForNextTry(): Promise<boolean> {
    const now = this.clock().getTime();
    this.until ??= toRepeatEnd(now, this.deadline);
    const left = this.until - now;
    if (this.over || left <= 0) {
      return false;
    }
    await this.pause(Math.min(toRepeatWait(this.waits, Math.random()), left));
    this.waits += 1;
    // After an abort no wait begins, and the tries end once five were made in all (MEX-214).
    this.over = this.signal.aborted && this.waits >= TRIES_AFTER_ABORT;
    return true;
  }

  private pause(ms: number): Promise<void> {
    const { signal } = this;
    if (signal.aborted) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const end = () => {
        clearTimeout(timer);
        signal.removeEventListener('abort', end);
        resolve();
      };
      const timer = setTimeout(end, ms);
      signal.addEventListener('abort', end);
    });
  }
}
