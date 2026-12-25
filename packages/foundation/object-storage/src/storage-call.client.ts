import { metrics } from '@opentelemetry/api';
import { CallDeadline } from './call-deadline.state.js';
import { ObjectStorageError } from './object-storage.errors.js';
import { assertNotAborted } from './object-storage.rules.js';
import { isNoSuchKey } from './s3-error.rules.js';

/** In seconds: from an object nearby to the call deadline. */
const DURATION_BOUNDARIES = [
  0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30,
];

/** The calls of one storage: each runs under its deadline, fails as a storage failure and is measured. */
export class StorageCalls {
  private readonly durations = metrics
    .getMeter('offscreen.object_storage')
    .createHistogram('offscreen.object_storage.operation.duration', {
      unit: 's',
      advice: { explicitBucketBoundaries: DURATION_BOUNDARIES },
    });

  /** Runs one request; an answer that arrives after an abort is no answer. */
  async run<Answer>(
    operation: 'put' | 'get' | 'delete',
    signal: AbortSignal | undefined,
    request: (abortSignal: AbortSignal) => Promise<Answer>,
  ): Promise<Answer> {
    assertNotAborted(signal);
    const deadline = new CallDeadline(signal);
    const startedAt = performance.now();
    let outcome = 'completed';
    try {
      const answer = await request(deadline.signal);
      assertNotAborted(deadline.signal);
      return answer;
    } catch (error) {
      const failure = this.toStorageError(error, deadline.signal);
      outcome = signal?.aborted === true ? 'cancelled' : failure.code;
      throw failure;
    } finally {
      deadline.clear();
      this.durations.record((performance.now() - startedAt) / 1000, {
        'offscreen.object_storage.operation': operation,
        'offscreen.object_storage.outcome': outcome,
      });
    }
  }

  private toStorageError(
    error: unknown,
    signal: AbortSignal,
  ): ObjectStorageError {
    if (error instanceof ObjectStorageError) {
      return error;
    }
    const isMissing = !signal.aborted && isNoSuchKey(error);
    return new ObjectStorageError(isMissing ? 'missing' : 'unavailable', {
      cause: error,
    });
  }
}
