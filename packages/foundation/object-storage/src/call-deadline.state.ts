const requestDeadlineMs = 30_000;

/** Per-call 30 s deadline combined with the caller's signal. `clear` must always be called. */
export class CallDeadline {
  readonly signal: AbortSignal;
  private readonly timer: NodeJS.Timeout;

  constructor(caller: AbortSignal | undefined) {
    const controller = new AbortController();
    this.timer = setTimeout(() => {
      controller.abort(new Error('object-storage-deadline'));
    }, requestDeadlineMs);
    this.signal = caller
      ? AbortSignal.any([caller, controller.signal])
      : controller.signal;
  }

  clear(): void {
    clearTimeout(this.timer);
  }
}
