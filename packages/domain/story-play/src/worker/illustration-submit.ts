// Submitting an illustration's job at most once, and reading its status (SP-212, SP-213).
import { and, eq } from 'drizzle-orm';
import { Context } from '@temporalio/activity';
import type { ImageGenerator, PreparedImageJob } from '@offscreen/images';
import { lockStoryRoot } from '@offscreen/stories';
import {
  financeTransaction,
  releaseAttempt,
} from '@offscreen/usage/composition';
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
  reportOutcome,
  settleAndFail,
  unknownOutcome,
  type IllustrationActivityDeps,
  type IllustrationRow,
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
  return generator === undefined || row.requestId === null
    ? END
    : { next: 'poll', requestId: row.requestId, pollMs: pollMsOf(generator) };
}

/** The job's submission is not provable as unsent: its hold stays, with the id when known (SP-213). */
export async function holdAndFail(
  deps: IllustrationActivityDeps,
  row: IllustrationRow,
): Promise<IllustrationStep> {
  const attempt = await attemptOf(deps.db, row);
  await settleAndFail(deps, row, {
    attemptId: attempt?.attemptId,
    outcome: unknownOutcome(row.requestId),
    failure: 'submission_unknown',
    submission: 'unknown',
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

/** The transition to `sending` is committed before anything is sent; a rerun finds it and sends nothing. */
async function markSending(
  deps: IllustrationActivityDeps,
  row: IllustrationRow,
  job: PreparedImageJob,
): Promise<boolean> {
  const sending = await deps.db
    .update(storyIllustration)
    .set({
      submission: 'sending',
      promptSha256: job.sha256,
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
  return sending.length > 0;
}

/** SP-213: the one submission of a job; anything not provably unsent keeps its hold. */
export async function submit(
  deps: IllustrationActivityDeps,
  row: IllustrationRow,
): Promise<IllustrationStep> {
  const generator = await generatorOf(deps, row);
  const attempt = await attemptOf(deps.db, row);
  if (generator === undefined || attempt?.state !== 'authorized') {
    return END;
  }
  const job = prepare(generator, await promptOf(deps, row));
  if (job?.quoteMicrousd !== attempt.amountMicrousd) {
    return releaseUnsent(deps, row, attempt.attemptId, 'prompt_unavailable');
  }
  if (!(await markSending(deps, row, job))) {
    return holdAndFail(deps, row);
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
  return pollStep(deps, { ...row, requestId: outcome.requestId });
}

const STATUS_STEP = {
  completed: 'completed',
  failed: 'failed',
  not_found: 'lost',
  queued: 'waiting',
  running: 'waiting',
  unavailable: 'waiting',
} as const;

/** One status read of the job; a read that did not answer is waiting, bounded by the deadline. */
export async function statusOf(
  deps: IllustrationActivityDeps,
  row: IllustrationRow | undefined,
): Promise<'waiting' | 'completed' | 'failed' | 'lost'> {
  const generator = row ? await generatorOf(deps, row) : undefined;
  if (row?.state !== 'pending' || row.requestId === null || !generator) {
    return 'lost';
  }
  const status = await generator.status(row.requestId, {
    signal: Context.current().cancellationSignal,
  });
  return STATUS_STEP[status.kind];
}
