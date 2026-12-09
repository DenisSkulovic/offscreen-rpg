// Bounded, non-blocking preview handoff (LWP §8). The single native stream consumer offers chunks
// synchronously and never awaits the publisher. A full queue, a publisher failure or a publisher
// refusal turns preview off for good; generation is unaffected. The publisher drain is bounded and
// never part of the generation's cleanup or terminal state.

export interface PreviewHandoffOptions<C> {
  /** Maximum chunks waiting for the publisher; one more turns preview off. */
  readonly maxChunks: number;
  /** Maximum bytes waiting for the publisher; more turns preview off. */
  readonly maxBytes: number;
  /** Delivers one chunk. A rejection or a resolved `false` (refusal) turns preview off. */
  readonly publish: (chunk: C) => Promise<void | boolean>;
  /** Upper bound for `drain()`; the remainder is dropped. */
  readonly drainMs: number;
  /** Abortable timer that resolves true when elapsed; defaults to `setTimeout`. */
  readonly sleep?: (ms: number, signal: AbortSignal) => Promise<boolean>;
}

export interface PreviewHandoff<C> {
  /** O(1) and synchronous: queues the chunk, or drops it once preview is off. Never throws. */
  offer(chunk: C, bytes: number): void;
  /** Waits for the publisher for at most `drainMs`, then drops what remains. Never rejects. */
  drain(): Promise<void>;
  state(): 'on' | 'off';
}

const timerSleep = (ms: number, signal: AbortSignal): Promise<boolean> =>
  new Promise((resolve) => {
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

export function createPreviewHandoff<C>(
  options: PreviewHandoffOptions<C>,
): PreviewHandoff<C> {
  const { maxChunks, maxBytes, publish, drainMs } = options;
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
  const sleep = options.sleep ?? timerSleep;
  let queue: { chunk: C; bytes: number }[] = [];
  let queuedBytes = 0;
  let off = false;
  let pump: Promise<void> | undefined;

  const turnOff = (): void => {
    off = true;
    queue = [];
    queuedBytes = 0;
  };

  const run = async (): Promise<void> => {
    try {
      while (!off) {
        const next = queue.shift();
        if (next === undefined) {
          return;
        }
        queuedBytes -= next.bytes;
        try {
          if ((await publish(next.chunk)) === false) {
            turnOff();
          }
        } catch {
          turnOff();
        }
      }
    } finally {
      // Cleared synchronously with the final empty check, so a later offer always restarts the pump.
      pump = undefined;
    }
  };

  return {
    offer(chunk, bytes) {
      if (off) {
        return;
      }
      if (queue.length + 1 > maxChunks || queuedBytes + bytes > maxBytes) {
        turnOff();
        return;
      }
      queue.push({ chunk, bytes });
      queuedBytes += bytes;
      // Deferred so a slow synchronous publisher never runs on the offering path.
      pump ??= Promise.resolve().then(run);
    },
    async drain() {
      const active = pump;
      if (active !== undefined) {
        const timer = new AbortController();
        await Promise.race([
          active.then(
            () => undefined,
            () => undefined,
          ),
          sleep(drainMs, timer.signal).then(
            () => undefined,
            () => undefined,
          ),
        ]);
        timer.abort();
      }
      turnOff();
    },
    state: () => (off ? 'off' : 'on'),
  };
}
