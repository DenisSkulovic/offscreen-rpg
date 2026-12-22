// Sending a job at most once (MEX-35, MEX-36). The database says where a job is, so a rerun finds
// its recorded transition and sends nothing a second time.
import { and, eq, isNull } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import type { ImageGenerator, PreparedImageJob } from '@offscreen/images';
import type { AttemptView } from '@offscreen/usage/composition';
import { modelImageJob } from '../db/tables.js';
import { queueDisposal } from './disposal.js';
import { refusalOf } from './authorize.js';
import {
  END,
  attemptOf,
  endJob,
  generatorOf,
  settleAndFail,
  inJob,
  untilOf,
} from './job.js';
import {
  IMAGE_JOB_SEND_MARGIN_MS,
  IMAGE_JOB_SIZE,
  pollMsOf,
} from './policy.js';
import type {
  ImageJobDeps,
  ImageJobFailure,
  ImageJobRow,
  ImageJobStep,
} from './types.js';

const pollOf = (generator: ImageGenerator | undefined): ImageJobStep => ({
  next: 'poll',
  pollMs: pollMsOf(generator),
});

/** The job is proven unsent: its attempt is released and the job fails (MEX-36). */
const releaseUnsent = (
  deps: ImageJobDeps,
  row: ImageJobRow,
  attempt: AttemptView,
  failure: ImageJobFailure,
): Promise<ImageJobStep> =>
  endJob(deps, row, {
    failure,
    submission: 'not_sent',
    attempt: { of: attempt, as: 'not_sent' },
  });

/** The wire for the consumer's prompt; none when it gives no text or the generator refuses it (MEX-37). */
async function prepared(
  deps: ImageJobDeps,
  tx: Tx,
  row: ImageJobRow,
  generator: ImageGenerator,
): Promise<PreparedImageJob | undefined> {
  const prompt = await deps.consumer.prompt(tx, row.subject);
  if (prompt === undefined) {
    return undefined;
  }
  try {
    return generator.prepare({ prompt, ...IMAGE_JOB_SIZE });
  } catch {
    return undefined;
  }
}

/**
 * The transition to `sending` is committed before anything is sent, together with a fresh check
 * of the consumer, the prompt, the quote and the deadline under the consumer's lock (MEX-35); a
 * rerun finds the transition and sends nothing. A refused job is released unsent and fails.
 */
async function gateSending(
  deps: ImageJobDeps,
  row: ImageJobRow,
  attempt: AttemptView,
  generator: ImageGenerator,
): Promise<PreparedImageJob | 'taken' | 'refused'> {
  return inJob(deps, row, 'the send gate', async (job) => {
    const wire = await prepared(deps, job.tx, row, generator);
    const refusal =
      refusalOf(await job.admit()) ??
      (deps.clock().getTime() > untilOf(row) - IMAGE_JOB_SEND_MARGIN_MS
        ? 'deadline'
        : undefined) ??
      (wire?.quoteMicrousd === attempt.amountMicrousd
        ? undefined
        : 'prompt_unavailable');
    if (refusal !== undefined || wire === undefined) {
      await job.fail({
        failure: refusal ?? 'prompt_unavailable',
        submission: 'not_sent',
        attempt: { of: attempt, as: 'not_sent' },
      });
      return 'refused';
    }
    const sending = await job.tx
      .update(modelImageJob)
      .set({ submission: 'sending', updatedAt: deps.clock().toISOString() })
      .where(
        and(
          eq(modelImageJob.id, row.id),
          eq(modelImageJob.state, 'pending'),
          eq(modelImageJob.submission, 'unsent'),
        ),
      )
      .returning({ id: modelImageJob.id });
    return sending.length > 0 ? wire : 'taken';
  });
}

/** The provider's request id is kept on the job as soon as it is known (MEX-35). */
async function recordAccepted(
  deps: ImageJobDeps,
  row: ImageJobRow,
  requestId: string,
): Promise<void> {
  const recorded = await deps.db
    .update(modelImageJob)
    .set({
      submission: 'accepted',
      requestId,
      updatedAt: deps.clock().toISOString(),
    })
    .where(
      and(eq(modelImageJob.id, row.id), eq(modelImageJob.state, 'pending')),
    )
    .returning({ id: modelImageJob.id });
  if (recorded.length === 0) {
    // The job ended while it was being sent: its request id is still recorded, and the provider's job
    // is queued for disposal, since nothing will ever read it.
    await deps.db.transaction(async (tx) => {
      await tx
        .update(modelImageJob)
        .set({ requestId, updatedAt: deps.clock().toISOString() })
        .where(
          and(eq(modelImageJob.id, row.id), isNull(modelImageJob.requestId)),
        );
      await queueDisposal(tx, { id: row.id, requestId, route: row.route });
    });
  }
}

/** Sends the job once; what the provider answered decides the release, the settlement or the polling. */
async function send(
  deps: ImageJobDeps,
  row: ImageJobRow,
  attempt: AttemptView,
  { generator, wire, signal }: Sending,
): Promise<ImageJobStep> {
  const outcome = await generator.submit(wire, { permit: () => true, signal });
  if (outcome.kind === 'not_sent') {
    return releaseUnsent(deps, row, attempt, 'not_sent');
  }
  if (outcome.kind === 'unknown') {
    return settleAndFail(deps, {
      ...row,
      requestId: outcome.requestId ?? null,
    });
  }
  await recordAccepted(deps, row, outcome.requestId);
  return pollOf(generator);
}

interface Sending {
  readonly generator: ImageGenerator;
  readonly wire: PreparedImageJob;
  readonly signal: AbortSignal;
}

/** The transition to `sending` is committed (gate), then the job is sent. */
async function sendAuthorized(
  deps: ImageJobDeps,
  row: ImageJobRow,
  attempt: AttemptView,
  signal: AbortSignal,
): Promise<ImageJobStep> {
  const generator = generatorOf(deps, row);
  if (generator === undefined) {
    return releaseUnsent(deps, row, attempt, 'no_generator');
  }
  const gate = await gateSending(deps, row, attempt, generator);
  if (gate === 'refused') {
    return END;
  }
  return gate === 'taken'
    ? settleAndFail(deps, row)
    : send(deps, row, attempt, { generator, wire: gate, signal });
}

/** MEX-35: the one submission of a job; anything not provably unsent costs its quote. */
export async function submitStep(
  deps: ImageJobDeps,
  row: ImageJobRow,
  signal: AbortSignal,
): Promise<ImageJobStep> {
  if (row.state !== 'pending') {
    return END;
  }
  if (row.submission === 'accepted') {
    return pollOf(generatorOf(deps, row));
  }
  if (row.submission !== 'unsent') {
    return settleAndFail(deps, row);
  }
  const attempt = await attemptOf(deps, row);
  return attempt?.state === 'authorized'
    ? sendAuthorized(deps, row, attempt, signal)
    : settleAndFail(deps, row, 'no_attempt');
}
