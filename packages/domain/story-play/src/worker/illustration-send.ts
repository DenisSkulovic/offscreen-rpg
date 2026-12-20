// Sending an illustration's job at most once (SP-212, SP-213). The database says where a job
// is, so a rerun finds its recorded transition and sends nothing a second time.
import { and, eq } from 'drizzle-orm';
import { Context } from '@temporalio/activity';
import type { ImageGenerator, PreparedImageJob } from '@offscreen/images';
import { reportOutcome } from '../model-call/settle.js';
import { storyIllustration } from '../db/tables/illustrations.js';
import type { AttemptView } from '@offscreen/usage/composition';
import { ILLUSTRATION_SEND_MARGIN_MS } from '../illustration.js';
import { refusalOf } from './illustration-authorize.js';
import { prepareJob } from './illustration-prompt.js';
import {
  END,
  attemptOf,
  endJob,
  generatorOf,
  holdAndFail,
  inJob,
  pollMsOf,
  unknownOutcome,
  untilOf,
  type IllustrationActivityDeps,
  type IllustrationRow,
  type IllustrationStep,
} from './illustration-job.js';

const pollOf = (
  generator: ImageGenerator | undefined,
  row: IllustrationRow,
): IllustrationStep => ({
  next: 'poll',
  pollMs: pollMsOf(generator),
  untilMs: untilOf(row),
});

/** The job is proven unsent: the hold is released and the illustration fails (SP-213). */
const releaseUnsent = (
  deps: IllustrationActivityDeps,
  row: IllustrationRow,
  attemptId: string,
  failure: string,
): Promise<IllustrationStep> =>
  endJob(deps, row, {
    failure,
    submission: 'not_sent',
    attempt: { id: attemptId, as: 'not_sent' },
  });

/**
 * The transition to `sending` is committed before anything is sent, together with a fresh check
 * of the requester, the story, the passage and the deadline under the story's lock (SP-212); a
 * rerun finds the transition and sends nothing. A refused job is released unsent and fails.
 */
async function gateSending(
  deps: IllustrationActivityDeps,
  row: IllustrationRow,
  attemptId: string,
): Promise<'sending' | 'taken' | 'refused'> {
  return inJob(deps, row, 'the send gate', async (job) => {
    const refusal =
      (await refusalOf(job.tx, row)) ??
      (deps.clock().getTime() > untilOf(row) - ILLUSTRATION_SEND_MARGIN_MS
        ? 'deadline'
        : undefined);
    if (refusal !== undefined) {
      await job.fail({
        failure: refusal,
        submission: 'not_sent',
        attempt: { id: attemptId, as: 'not_sent' },
      });
      return 'refused';
    }
    const sending = await job.tx
      .update(storyIllustration)
      .set({ submission: 'sending', updatedAt: deps.clock().toISOString() })
      .where(
        and(
          eq(storyIllustration.id, row.id),
          eq(storyIllustration.state, 'pending'),
          eq(storyIllustration.submission, 'unsent'),
        ),
      )
      .returning({ id: storyIllustration.id });
    return sending.length > 0 ? 'sending' : 'taken';
  });
}

/** USG-24: the provider's request id is the effect id as soon as it is known; the hold stays until the cost is. */
async function recordAccepted(
  deps: IllustrationActivityDeps,
  row: IllustrationRow,
  attemptId: string,
  requestId: string,
): Promise<void> {
  await deps.db
    .update(storyIllustration)
    .set({
      submission: 'accepted',
      requestId,
      updatedAt: deps.clock().toISOString(),
    })
    .where(eq(storyIllustration.id, row.id));
  try {
    await inJob(deps, row, 'the early report', (job) =>
      reportOutcome(job.tx, job.fin, attemptId, unknownOutcome(requestId)),
    );
  } catch (error) {
    // The settlement reports the id again.
    console.error(`story play: illustration ${row.id} id report failed`, error);
  }
}

/** Sends the job once; what the provider answered decides the release, the hold or the polling. */
async function send(
  deps: IllustrationActivityDeps,
  row: IllustrationRow,
  attemptId: string,
  { generator, job }: { generator: ImageGenerator; job: PreparedImageJob },
): Promise<IllustrationStep> {
  const outcome = await generator.submit(job, {
    permit: () => true,
    signal: Context.current().cancellationSignal,
  });
  if (outcome.kind === 'not_sent') {
    return releaseUnsent(deps, row, attemptId, 'not_sent');
  }
  if (outcome.kind === 'unknown') {
    return holdAndFail(deps, {
      ...row,
      requestId: outcome.requestId ?? null,
    });
  }
  await recordAccepted(deps, row, attemptId, outcome.requestId);
  return pollOf(generator, row);
}

/** The transition to `sending` is committed (gate), then the job is sent. */
async function sendAuthorized(
  deps: IllustrationActivityDeps,
  row: IllustrationRow,
  attempt: AttemptView,
): Promise<IllustrationStep> {
  const unsent = (failure: string) =>
    releaseUnsent(deps, row, attempt.attemptId, failure);
  const generator = await generatorOf(deps, row);
  if (generator === undefined) {
    return unsent('no_generator');
  }
  const job = await prepareJob(deps, row, generator);
  if (job?.quoteMicrousd !== attempt.amountMicrousd) {
    return unsent('prompt_unavailable');
  }
  const gate = await gateSending(deps, row, attempt.attemptId);
  if (gate === 'refused') {
    return END;
  }
  return gate === 'taken'
    ? holdAndFail(deps, row)
    : send(deps, row, attempt.attemptId, { generator, job });
}

/** SP-213: the one submission of a job; anything not provably unsent keeps its hold. */
export async function submitStep(
  deps: IllustrationActivityDeps,
  row: IllustrationRow,
): Promise<IllustrationStep> {
  if (row.state !== 'pending') {
    return END;
  }
  if (row.submission === 'accepted') {
    return pollOf(await generatorOf(deps, row), row);
  }
  if (row.submission !== 'unsent') {
    return holdAndFail(deps, row);
  }
  const attempt = await attemptOf(deps.db, row);
  return attempt?.state === 'authorized'
    ? sendAuthorized(deps, row, attempt)
    : holdAndFail(deps, row, 'no_attempt');
}
