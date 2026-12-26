/** The stop of one turn or of one part of it: from outside, through the caller's signal, or because its permission ended. */
export class AttemptCancellation {
  private readonly controller = new AbortController();
  private stopped = false;

  readonly signal: AbortSignal;

  /** Joined without a listener: many of these may live on one caller's signal. */
  constructor(outer: AbortSignal) {
    this.signal = AbortSignal.any([outer, this.controller.signal]);
  }

  /** True once `stop` was called; the caller's signal alone does not count. */
  get wasStopped(): boolean {
    return this.stopped;
  }

  get isCancelled(): boolean {
    return this.signal.aborted;
  }

  /** A stop from outside is no withdrawal: the step ends with its reason, not an answer (SP-64). */
  throwIfStoppedFromOutside(): void {
    if (!this.stopped) {
      this.signal.throwIfAborted();
    }
  }

  stop(): void {
    this.stopped = true;
    this.controller.abort();
  }
}
