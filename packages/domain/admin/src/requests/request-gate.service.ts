import { refused } from '../authorizing/admin-result.mapper.js';
import type { AdminResult } from '../authorizing/admin-result.types.js';
import type { FailureReporter } from '../failures/failure-reporter.service.js';

/** Further requests are refused at once; nothing waits in a queue. */
const MAX_ACTIVE_REQUESTS = 4;

/**
 * At most four requests at once; the rest are refused, never queued. Only failures
 * before any change was attempted reach the catch: a change answers its own once
 * Usage may have written.
 */
export class RequestGateService {
  private readonly active = new Set<Promise<unknown>>();
  private stopped = false;

  constructor(private readonly failures: FailureReporter) {}

  admit<T>(
    operation: string,
    work: () => Promise<AdminResult<T>>,
  ): Promise<AdminResult<T>> {
    if (this.stopped || this.active.size >= MAX_ACTIVE_REQUESTS) {
      return Promise.resolve(refused('unavailable'));
    }
    const running: Promise<AdminResult<T>> = work()
      .catch((error: unknown) => {
        this.failures.reportThrown(operation, error);
        return refused('unavailable');
      })
      .finally(() => this.active.delete(running));
    this.active.add(running);
    return running;
  }

  /** For shutdown: refuse new requests, then await `settled()`. */
  stopAdmission(): void {
    this.stopped = true;
  }

  async settled(): Promise<void> {
    await Promise.allSettled([...this.active]);
  }
}
