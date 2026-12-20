// Authorizing a job: reserve, then authorize under the consumer's lock (MEX-33, MEX-34).
import {
  authorizeAttempt,
  bindExecution,
  reserveAttempt,
} from '@offscreen/usage/composition';
import type { ImageGenerator } from '@offscreen/images';
import {
  END,
  SUBMIT,
  attemptOf,
  generatorOf,
  holdAndFail,
  inJob,
} from './job.js';
import { attemptKeyOf, executionOf, imageJobAllocation } from './policy.js';
import {
  ImageJobUnacknowledged,
  type Admission,
  type ImageJobDeps,
  type ImageJobFailure,
  type ImageJobRow,
  type ImageJobStep,
} from './types.js';

/** Reasons Usage gives that a rerun can get past. */
const TRANSIENT = new Set(['busy', 'transaction_failed', 'live_busy']);

const REFUSALS = { gone: 'gone', stop: 'stopped' } as const;

/** Why a job may not spend or send now: its subject is gone or may not continue (MEX-32). */
export const refusalOf = (
  admission: Admission,
): Extract<ImageJobFailure, 'gone' | 'stopped'> | undefined =>
  admission === 'continue' ? undefined : REFUSALS[admission];

/** Reserves the quote under the job's own execution; a refusal fails the job with nothing held. */
async function reserve(
  deps: ImageJobDeps,
  row: ImageJobRow,
  generator: ImageGenerator | undefined,
): Promise<boolean> {
  return inJob(deps, row, 'the reservation', async (job) => {
    const execution = executionOf(row.id);
    const bound = await bindExecution(job.tx, job.fin, {
      operationId: row.operationId,
      execution,
    });
    if (bound.status !== 'bound') {
      throw new Error(`the operation was not bound: ${bound.status}`);
    }
    if (generator === undefined) {
      await job.fail({ failure: 'no_generator' });
      return false;
    }
    const { maxMicrousd, ...allocation } = imageJobAllocation(generator);
    const reserved = await reserveAttempt(job.tx, job.fin, {
      operationId: row.operationId,
      execution,
      attemptKey: attemptKeyOf(row.id),
      ...allocation,
      amountMicrousd: maxMicrousd,
    });
    if (reserved.status === 'reserved' || reserved.status === 'existing') {
      return true;
    }
    if (reserved.status === 'denied' && TRANSIENT.has(reserved.reason)) {
      throw new ImageJobUnacknowledged('the reservation');
    }
    await job.fail({ failure: 'not_reserved' });
    return false;
  });
}

/** MEX-34: the consumer's `admit` is checked in the finance transaction that authorizes. */
async function authorize(
  deps: ImageJobDeps,
  row: ImageJobRow,
  attemptId: string,
): Promise<boolean> {
  return inJob(deps, row, 'the authorization', async (job) => {
    let refusal: ImageJobFailure | undefined = refusalOf(await job.admit());
    if (refusal === undefined) {
      const granted = await authorizeAttempt(job.tx, job.fin, {
        attemptId,
        execution: executionOf(row.id),
      });
      if (granted.status === 'authorized') {
        return true;
      }
      if (granted.status === 'denied' && TRANSIENT.has(granted.reason)) {
        throw new ImageJobUnacknowledged('the authorization');
      }
      refusal = 'not_authorized';
    }
    await job.fail({
      failure: refusal,
      attempt: { id: attemptId, as: 'release' },
    });
    return false;
  });
}

/** Reserves, then authorizes under the consumer's lock; a refusal spends nothing. */
export async function authorizeStep(
  deps: ImageJobDeps,
  row: ImageJobRow,
): Promise<ImageJobStep> {
  if (row.state !== 'pending') {
    return END;
  }
  if (row.submission !== 'unsent') {
    return SUBMIT;
  }
  if (!(await reserve(deps, row, generatorOf(deps, row)))) {
    return END;
  }
  const attempt = await attemptOf(deps.db, row);
  if (attempt?.state === 'authorized') {
    return SUBMIT;
  }
  if (attempt?.state !== 'reserved') {
    // Neither reserved nor authorized: not provable unsent, so the hold stays and the job fails.
    return holdAndFail(deps, row, 'no_attempt');
  }
  return (await authorize(deps, row, attempt.attemptId)) ? SUBMIT : END;
}
