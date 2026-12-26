/** One shutdown: asked for once, bounded by a deadline once one is set, and timed. */
export class StopState {
  requested = false;
  timedOut = false;
  /** Rejects if the stop outlives its bound. */
  readonly expired: Promise<never>;
  private expire: ((error: Error) => void) | undefined;
  private deadline: NodeJS.Timeout | undefined;
  private requestedAt: number | undefined;
  private boundMs: number | undefined;
  private act: () => void = () => undefined;

  constructor() {
    this.expired = new Promise<never>((resolve, reject) => {
      this.expire = reject;
    });
    // The host races this promise; the handler only keeps an unawaited expiry from being reported.
    this.expired.catch(() => undefined);
  }

  /** The bound of a stop asked for from now on. An earlier one has nothing to drain. */
  limit(boundMs: number): void {
    this.boundMs = boundMs;
  }

  /** Runs `action` when the stop is asked for, and at once if it already was. */
  whenRequested(action: () => void): void {
    this.act = action;
    if (this.requested) {
      action();
    }
  }

  /** Starts the deadline, if there is a bound. False when the stop was already asked for. */
  request(): boolean {
    if (this.requested) {
      return false;
    }
    this.requested = true;
    this.requestedAt = performance.now();
    if (this.boundMs !== undefined) {
      this.deadline = setTimeout(() => {
        this.timedOut = true;
        this.expire?.(new Error('The Worker did not stop in time'));
      }, this.boundMs);
    }
    this.act();
    return true;
  }

  /** Ends the deadline; the milliseconds since the request, if there was one. */
  finish(): number | undefined {
    clearTimeout(this.deadline);
    return this.requestedAt === undefined
      ? undefined
      : performance.now() - this.requestedAt;
  }
}
