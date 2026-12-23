/** One shutdown: asked for once, bounded by a deadline, and timed. */
export class StopState {
  requested = false;
  timedOut = false;
  /** Rejects if the stop outlives its bound. */
  readonly expired: Promise<never>;
  private expire: ((error: Error) => void) | undefined;
  private deadline: NodeJS.Timeout | undefined;
  private requestedAt: number | undefined;

  constructor(private readonly boundMs: number) {
    this.expired = new Promise<never>((resolve, reject) => {
      this.expire = reject;
    });
    // The host races this promise; the handler only keeps an unawaited expiry from being reported.
    this.expired.catch(() => undefined);
  }

  /** Starts the deadline. False when the stop was already asked for. */
  request(): boolean {
    if (this.requested) {
      return false;
    }
    this.requested = true;
    this.requestedAt = performance.now();
    this.deadline = setTimeout(() => {
      this.timedOut = true;
      this.expire?.(new Error('The Worker did not stop in time'));
    }, this.boundMs);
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
