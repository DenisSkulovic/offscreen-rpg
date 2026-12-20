// Submitting an illustration's job at most once, and reading its status (SP-212, SP-213).
import { and, eq } from 'drizzle-orm';
import { Context } from '@temporalio/activity';
import type { ImageGenerator, PreparedImageJob } from '@offscreen/images';
import { lockStoryRoot } from '@offscreen/stories';
import {
  financeTransaction,
  releaseAttempt,
} from '@offscreen/usage/composition';
import { reportOutcome } from '../model-call/settle.js';
import { refusalOf } from './illustration-authorize.js';
import { storyIllustration } from '../db/tables/illustrations.js';
import { storyPassage } from '../db/tables/progression.js';
import { ILLUSTRATION_SIZE } from '../illustration.js';
import { readTexts } from '../text.js';
import {
  END,
  announce,
  attemptOf,
  committed,
  executionOf,
  failIn,
  generatorOf,
  pollMsOf,
  untilOf,
  settleAndFail,
  unknownOutcome,
  type IllustrationActivityDeps,
  type IllustrationRow,
  type IllustrationStatus,
  type IllustrationStep,
} from './illustration-job.js';

/** SP-214: the prompt is this prefix and the passage's text. */
const PROMPT_PREFIX = 'Illustration of this story passage: ';
/** PIX-20: a prompt is at most this many UTF-8 bytes. */
const PROMPT_MAX_BYTES = 2000;

const isContinuation = (byte: number | undefined): boolean =>
  byte !== undefined && (byte & 0xc0) === 0x80;

/** A control character other than a line feed is not a prompt character (PIX-5). */
function plainOf(text: string): string {
  return Array.from(text, (char) => {
    const code = char.codePointAt(0) ?? 0;
    return (code < 0x20 && code !== 0x0a) || code === 0x7f ? ' ' : char;
  }).join('');
}

/** The prefix and text cut to the prompt bound at a character boundary. */
function cut(text: string): string {
  const bytes = Buffer.from(PROMPT_PREFIX + plainOf(text), 'utf8');
  let end = Math.min(bytes.length, PROMPT_MAX_BYTES);
  while (end > 0 && end < bytes.length && isContinuation(bytes[end])) {
    end -= 1;
  }
  return bytes.subarray(0, end).toString('utf8');
}

/** The passage's text as a prompt; none when the text is not present (SP-214). */
async function promptOf(
  deps: IllustrationActivityDeps,
  row: IllustrationRow,
): Promise<string | undefined> {
  const [passage] = await deps.db
    .select({ textId: storyPassage.textId })
    .from(storyPassage)
    .where(
      and(
        eq(storyPassage.storyId, row.storyId),
        eq(storyPassage.number, row.passageNumber),
      ),
    );
  if (passage === undefined) {
    return undefined;
  }
  const found = (await readTexts(deps.db, row.storyId, [passage.textId])).get(
    passage.textId,
  );
  return found?.state === 'present' && found.text.trim() !== ''
    ? cut(found.text)
    : undefined;
}

function prepare(
  generator: ImageGenerator,
  prompt: string | undefined,
): PreparedImageJob | undefined {
  try {
    return prompt === undefined
      ? undefined
      : generator.prepare({ prompt, ...ILLUSTRATION_SIZE });
  } catch {
    return undefined;
  }
}

/** The job's request id is known: polling carries on from the record. */
export async function pollStep(
  deps: IllustrationActivityDeps,
  row: IllustrationRow,
): Promise<IllustrationStep> {
  const generator = await generatorOf(deps, row);
  if (generator === undefined) {
    // An accepted job nobody can read any more: it is not provable unsent, so its hold stays.
    return holdAndFail(deps, row, 'no_generator');
  }
  return row.requestId === null
    ? holdAndFail(deps, row, 'no_job')
    : {
        next: 'poll',
        requestId: row.requestId,
        pollMs: pollMsOf(generator),
        untilMs: untilOf(row),
      };
}

/**
 * The job's outcome is not provable as unsent: its hold stays, with the id when known, and the
 * illustration fails, so no record is left without a way to finish (SP-213).
 */
export async function holdAndFail(
  deps: IllustrationActivityDeps,
  row: IllustrationRow,
  failure = 'submission_unknown',
): Promise<IllustrationStep> {
  const attempt = await attemptOf(deps.db, row);
  await settleAndFail(deps, row, {
    attemptId: attempt?.attemptId,
    outcome: unknownOutcome(row.requestId),
    failure,
    ...(row.submission === 'accepted'
      ? {}
      : { submission: 'unknown' as const }),
  });
  return END;
}

/** The job is proven unsent: the hold is released and the illustration fails (SP-213). */
async function releaseUnsent(
  deps: IllustrationActivityDeps,
  row: IllustrationRow,
  attemptId: string,
  failure: string,
): Promise<IllustrationStep> {
  committed(
    await financeTransaction(deps.db, async (tx, fin) => {
      await lockStoryRoot(tx, row.storyId);
      const released = await releaseAttempt(tx, fin, {
        attemptId,
        execution: executionOf(row.id),
        notSent: true,
      });
      if (released.status !== 'released') {
        throw new Error(`the release was refused: ${released.status}`);
      }
      await failIn({ tx, fin, deps }, row, failure, 'not_sent');
    }),
    'the release',
  );
  await announce(deps, row.storyId);
  return END;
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
    committed(
      await financeTransaction(deps.db, async (tx, fin) => {
        await reportOutcome(tx, fin, attemptId, unknownOutcome(requestId));
      }),
      'the early report',
    );
  } catch (error) {
    // The settlement reports the id again.
    console.error(`story play: illustration ${row.id} id report failed`, error);
  }
}

/**
 * The transition to `sending` is committed before anything is sent, together with a fresh check
 * of the requester, the story and the passage under the story's lock (SP-212); a rerun finds the
 * transition and sends nothing. A refused job is released unsent and fails.
 */
async function gateSending(
  deps: IllustrationActivityDeps,
  row: IllustrationRow,
  attemptId: string,
): Promise<'sending' | 'taken' | 'refused'> {
  const gate = committed(
    await financeTransaction(deps.db, async (tx, fin) => {
      await lockStoryRoot(tx, row.storyId);
      const refusal = await refusalOf(tx, row);
      if (refusal !== undefined) {
        const released = await releaseAttempt(tx, fin, {
          attemptId,
          execution: executionOf(row.id),
          notSent: true,
        });
        if (released.status !== 'released') {
          throw new Error(`the release was refused: ${released.status}`);
        }
        await failIn({ tx, fin, deps }, row, refusal, 'not_sent');
        return 'refused' as const;
      }
      const sending = await tx
        .update(storyIllustration)
        .set({
          submission: 'sending',
          updatedAt: deps.clock().toISOString(),
        })
        .where(
          and(
            eq(storyIllustration.id, row.id),
            eq(storyIllustration.state, 'pending'),
            eq(storyIllustration.submission, 'unsent'),
          ),
        )
        .returning({ id: storyIllustration.id });
      return sending.length > 0 ? ('sending' as const) : ('taken' as const);
    }),
    'the send gate',
  );
  if (gate === 'refused') {
    await announce(deps, row.storyId);
  }
  return gate;
}

/** SP-213: the one submission of a job; anything not provably unsent keeps its hold. */
export async function submit(
  deps: IllustrationActivityDeps,
  row: IllustrationRow,
): Promise<IllustrationStep> {
  const generator = await generatorOf(deps, row);
  const attempt = await attemptOf(deps.db, row);
  if (attempt?.state !== 'authorized') {
    return holdAndFail(deps, row, 'no_attempt');
  }
  if (generator === undefined) {
    return releaseUnsent(deps, row, attempt.attemptId, 'no_generator');
  }
  const job = prepare(generator, await promptOf(deps, row));
  if (job?.quoteMicrousd !== attempt.amountMicrousd) {
    return releaseUnsent(deps, row, attempt.attemptId, 'prompt_unavailable');
  }
  const gate = await gateSending(deps, row, attempt.attemptId);
  if (gate !== 'sending') {
    return gate === 'taken' ? holdAndFail(deps, row) : END;
  }
  const outcome = await generator.submit(job, {
    permit: () => true,
    signal: Context.current().cancellationSignal,
  });
  if (outcome.kind === 'not_sent') {
    return releaseUnsent(deps, row, attempt.attemptId, 'not_sent');
  }
  if (outcome.kind === 'unknown') {
    return holdAndFail(deps, { ...row, requestId: outcome.requestId ?? null });
  }
  await recordAccepted(deps, row, attempt.attemptId, outcome.requestId);
  return pollStep(deps, {
    ...row,
    submission: 'accepted',
    requestId: outcome.requestId,
  });
}

/** One status read of the job; a read that did not answer is waiting, bounded by the deadline. A failure brings its charge evidence, which the last Activity reports. */
export async function statusOf(
  deps: IllustrationActivityDeps,
  row: IllustrationRow | undefined,
): Promise<IllustrationStatus> {
  const generator = row ? await generatorOf(deps, row) : undefined;
  if (row?.state !== 'pending' || row.requestId === null || !generator) {
    return { kind: 'lost' };
  }
  const status = await generator.status(row.requestId, {
    signal: Context.current().cancellationSignal,
  });
  switch (status.kind) {
    case 'completed':
      return { kind: 'completed' };
    case 'failed':
      return { kind: 'failed', charge: status.charge };
    case 'not_found':
      return { kind: 'lost' };
    case 'queued':
    case 'running':
    case 'unavailable':
      return { kind: 'waiting' };
  }
}
