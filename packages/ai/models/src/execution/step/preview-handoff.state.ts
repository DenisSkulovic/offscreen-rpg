export interface PreviewHandoffOptions<C> {
  /** Chunks waiting for the publisher; one more turns preview off. */
  readonly maxChunks: number;
  /** Bytes waiting for the publisher; more turns preview off. */
  readonly maxBytes: number;
  /** Delivers one chunk. A rejection or a resolved `false` (refusal) turns preview off. */
  readonly publish: (chunk: C) => Promise<unknown>;
  /** Upper bound for `drain()`; the remainder is dropped. */
  readonly drainMs: number;
  /** Abortable timer that resolves true when elapsed; defaults to `setTimeout`. */
  readonly sleep?: (ms: number, signal: AbortSignal) => Promise<boolean>;
}

interface QueuedChunk<C> {
  readonly chunk: C;
  readonly bytes: number;
}

/** The bounded queue between the one reader of a stream and a publisher it never waits for (MOD-83 to MOD-85, MOD-87). */
export class PreviewHandoffState<C> {
  private queue: QueuedChunk<C>[] = [];
  private queuedBytes = 0;
  private off = false;
  private pump: Promise<void> | undefined;

  constructor(private readonly options: PreviewHandoffOptions<C>) {
    this.requireHandoffBounds(options);
  }

  /** O(1) and synchronous: queues the chunk, or drops it once preview is off. Never throws. */
  offer(chunk: C, bytes: number): void {
    if (this.off) {
      return;
    }
    const { maxChunks, maxBytes } = this.options;
    if (
      this.queue.length + 1 > maxChunks ||
      this.queuedBytes + bytes > maxBytes
    ) {
      this.turnOff();
      return;
    }
    this.queue.push({ chunk, bytes });
    this.queuedBytes += bytes;
    // Deferred so a slow synchronous publisher never runs on the offering path.
    this.pump ??= Promise.resolve().then(() => this.publishQueued());
  }

  /** Waits for the publisher for at most `drainMs`, then drops what remains. Never rejects. */
  async drain(): Promise<void> {
    const active = this.pump;
    if (active !== undefined) {
      await this.waitBounded(active);
    }
    this.turnOff();
  }

  state(): 'on' | 'off' {
    return this.off ? 'off' : 'on';
  }

  private requireHandoffBounds({
    maxChunks,
    maxBytes,
    drainMs,
  }: PreviewHandoffOptions<never>): void {
    if (
      !Number.isSafeInteger(maxChunks) ||
      maxChunks <= 0 ||
      !Number.isSafeInteger(maxBytes) ||
      maxBytes <= 0 ||
      !Number.isFinite(drainMs) ||
      drainMs <= 0
    ) {
      throw new RangeError('invalid preview handoff options');
    }
  }

  private async waitBounded(active: Promise<void>): Promise<void> {
    const {
      sleep = (ms: number, signal: AbortSignal) =>
        this.sleepOnTimer(ms, signal),
    } = this.options;
    const timer = new AbortController();
    const ignore = () => undefined;
    await Promise.race([
      active.then(ignore, ignore),
      sleep(this.options.drainMs, timer.signal).then(ignore, ignore),
    ]);
    timer.abort();
  }

  private async sleepOnTimer(
    ms: number,
    signal: AbortSignal,
  ): Promise<boolean> {
    return await new Promise((resolve) => {
      const timer = setTimeout(() => {
        resolve(true);
      }, ms);
      signal.addEventListener(
        'abort',
        () => {
          clearTimeout(timer);
          resolve(false);
        },
        { once: true },
      );
    });
  }

  private async publishQueued(): Promise<void> {
    try {
      while (!this.off) {
        const next = this.queue.shift();
        if (next === undefined) {
          return;
        }
        this.queuedBytes -= next.bytes;
        await this.publishOne(next.chunk);
      }
    } finally {
      // Cleared synchronously with the final empty check, so a later offer always restarts the pump.
      this.pump = undefined;
    }
  }

  private async publishOne(chunk: C): Promise<void> {
    try {
      if ((await this.options.publish(chunk)) === false) {
        this.turnOff();
      }
    } catch {
      this.turnOff();
    }
  }

  private turnOff(): void {
    this.off = true;
    this.queue = [];
    this.queuedBytes = 0;
  }
}
