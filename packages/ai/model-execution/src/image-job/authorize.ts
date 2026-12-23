// Authorizing a job: reserve, then authorize under the consumer's lock (MEX-33, MEX-34).
import {
  createUsageServices,
  type AttemptView,
} from '@offscreen/usage/composition';
import type { ImageGenerator } from '@offscreen/images';
import {
  END,
  SUBMIT,
  attemptOf,
  generatorOf,
  settleAndFail,
  inJob,
} from './job.js';
import { attemptKeyOf, executionOf, imageJobAllocation } from './policy.js';
import {
  type Admission,
  type ImageJobDeps,
  type ImageJobFailure,
  type ImageJobRow,
  type ImageJobStep,
} from './types.js';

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
    const usage = deps.usage ?? createUsageServices();
    const execution = executionOf(row.id);
    const bound = await usage.operations.bindExecution(job.tx, job.fin, {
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
    const reserved = await usage.attempts.reserveAttempt(job.tx, job.fin, {
      operationId: row.operationId,
      execution,
      attemptKey: attemptKeyOf(row.id),
      ...allocation,
      amountMicrousd: maxMicrousd,
    });
    if (reserved.status === 'reserved' || reserved.status === 'existing') {
      return true;
    }
    await job.fail({ failure: 'not_reserved' });
    return false;
  });
}

/** MEX-34: the consumer's `admit` is checked in the finance transaction that authorizes. */
async function authorize(
  deps: ImageJobDeps,
  row: ImageJobRow,
  attempt: AttemptView,
): Promise<boolean> {
  return inJob(deps, row, 'the authorization', async (job) => {
    let refusal: ImageJobFailure | undefined = refusalOf(await job.admit());
    if (refusal === undefined) {
      const granted = await (
        deps.usage ?? createUsageServices()
      ).attempts.authorizeAttempt(job.tx, job.fin, {
        attemptId: attempt.attemptId,
        execution: executionOf(row.id),
      });
      if (granted.status === 'authorized') {
        return true;
      }
      refusal = 'not_authorized';
    }
    await job.fail({
      failure: refusal,
      attempt: { of: attempt, as: 'release' },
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
  const attempt = await attemptOf(deps, row);
  if (attempt?.state === 'authorized') {
    return SUBMIT;
  }
  if (attempt?.state !== 'reserved') {
    // Neither reserved nor authorized: not provable unsent, so the job costs its quote and fails.
    return settleAndFail(deps, row, 'no_attempt');
  }
  return (await authorize(deps, row, attempt)) ? SUBMIT : END;
}
