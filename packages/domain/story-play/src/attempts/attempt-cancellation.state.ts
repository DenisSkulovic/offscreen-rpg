/** The stop of one turn: from outside, through the caller's signal, or because its permission ended. */
export class AttemptCancellation {
  private readonly controller = new AbortController();
  private stopped = false;

  constructor(outer: AbortSignal) {
    if (outer.aborted) {
      this.controller.abort(outer.reason);
    }
    outer.addEventListener(
      'abort',
      () => {
        this.controller.abort(outer.reason);
      },
      { once: true },
    );
  }

  get signal(): AbortSignal {
    return this.controller.signal;
  }

  /** True once `stop` was called; the caller's signal alone does not count. */
  get wasStopped(): boolean {
    return this.stopped;
  }

  get isCancelled(): boolean {
    return this.controller.signal.aborted;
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
