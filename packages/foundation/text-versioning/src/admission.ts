/**
 * Per-process admission for large codec jobs. Large inputs hold several times their size in
 * memory while compressing, so a few concurrent jobs are admitted and a bounded queue waits;
 * beyond that the caller is told to back off instead of growing an unbounded backlog.
 */
export class CodecBusyError extends Error {
  constructor() {
    super('codec admission queue is full');
    this.name = 'CodecBusyError';
  }
}

export interface AdmissionLimits {
  /** Inputs strictly larger than this many bytes need a permit. */
  readonly thresholdBytes: number;
  readonly permits: number;
  readonly maxWaiters: number;
}

export const DEFAULT_ADMISSION: AdmissionLimits = {
  thresholdBytes: 1_048_576,
  permits: 4,
  maxWaiters: 64,
};

export class Admission {
  private available: number;
  private readonly waiters: Array<() => void> = [];

  constructor(private readonly limits: AdmissionLimits = DEFAULT_ADMISSION) {
    this.available = limits.permits;
  }

  get waiting(): number {
    return this.waiters.length;
  }

  /** Runs `job`, holding a permit when `inputBytes` exceeds the threshold. */
  async run<T>(inputBytes: number, job: () => Promise<T>): Promise<T> {
    if (inputBytes <= this.limits.thresholdBytes) {
      return job();
    }
    return this.runWithPermit(job);
  }

  /** Runs `job` holding a permit, whatever its input size. */
  async runWithPermit<T>(job: () => Promise<T>): Promise<T> {
    await this.acquire();
    try {
      return await job();
    } finally {
      this.release();
    }
  }

  private acquire(): Promise<void> {
    if (this.available > 0) {
      this.available -= 1;
      return Promise.resolve();
    }
    if (this.waiters.length >= this.limits.maxWaiters) {
      return Promise.reject(new CodecBusyError());
    }
    return new Promise((resolve) => this.waiters.push(resolve));
  }

  private release(): void {
    // Hand the permit straight to the oldest waiter so it is never observable as free.
    const next = this.waiters.shift();
    if (next) {
      next();
    } else {
      this.available += 1;
    }
  }
}
