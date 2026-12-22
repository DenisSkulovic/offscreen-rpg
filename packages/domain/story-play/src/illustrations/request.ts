import { randomUUID } from 'node:crypto';
import { and, eq, ne } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { usageOf, type FinanceLock } from '@offscreen/usage/composition';
import type { ImageGenerator } from '@offscreen/images';
import {
  IMAGE_JOB_LIFETIME_MS,
  imageJobAllocation,
  imageJobQuote,
  openImageJob,
} from '@offscreen/model-execution';
import { ILLUSTRATION_CONSUMER } from './hooks.js';
import { scopeErased } from '@offscreen/text-versioning/store';
import { storyIllustration } from '../db/tables/illustrations.js';
import { storyPassage } from '../db/tables/progression.js';
import {
  requestIllustrationInputSchema,
  type RequestIllustrationInput,
} from '../schemas/shapes.js';
import { SpendingService } from '../spending/spending.service.js';
import { spendingRefusal } from '../spending/spending.rules.js';
import { lockAndAuthorize, storyMode } from '../commands/story.js';
import { Refused } from '../story-play.errors.js';
import { refuse } from '../refusal.mapper.js';
import type { Actor, Refusal, Result } from '../story-play.types.js';
import type { StoryPlayConfig } from '../story-play-config.types.js';

/** What the steps of a request run with. */
interface Funded {
  readonly tx: Tx;
  readonly fin: FinanceLock;
  readonly config: StoryPlayConfig;
  readonly actor: Actor;
}

export interface IllustrationRequested {
  readonly illustrationId: string;
  /** True when the passage already had a live illustration and nothing was opened. */
  readonly replayed: boolean;
}

/** SP-208: the payer, then play authority, a live story and a published passage; anything else is `not_found`. */
async function authorize(
  funded: Funded,
  input: RequestIllustrationInput,
): Promise<string> {
  const { tx, fin, config, actor } = funded;
  const { storyId, passage } = input;
  const payer = await usageOf(config).lockPayer(tx, fin, actor.userId);
  if (payer.status === 'denied') {
    throw new Refused(refusalOf(payer.reason));
  }
  await lockAndAuthorize(tx, actor, storyId);
  if (await scopeErased(tx, storyId)) {
    throw new Refused(refuse('not_found'));
  }
  const [published] = await tx
    .select({ number: storyPassage.number })
    .from(storyPassage)
    .where(
      and(eq(storyPassage.storyId, storyId), eq(storyPassage.number, passage)),
    );
  if (published === undefined) {
    throw new Refused(refuse('not_found'));
  }
  return payer.accountId;
}

/** SP-36: Usage's reason as the participant's refusal; any other reason is a defect. */
function refusalOf(reason: string): Refusal {
  const refusal = spendingRefusal(reason);
  if (refusal === undefined) {
    throw new Error(`Usage refused: ${reason}`);
  }
  return refusal;
}

/** SP-212: the one funded operation and the illustration record, in the finance transaction. */
async function open(
  funded: Funded,
  input: RequestIllustrationInput,
  accountId: string,
  generator: ImageGenerator,
): Promise<{ illustrationId: string; jobId: string }> {
  const { tx, fin, config, actor } = funded;
  const illustrationId = randomUUID();
  const opened = await usageOf(config).openOperation(tx, fin, {
    taskKey: `story-play:illustration:${illustrationId}`,
    mode: await storyMode(tx, input.storyId),
    accountId,
    allocations: [imageJobAllocation(generator)],
    maxAttempts: 1,
    // The job's own lifetime (MEX-29).
    deadline: new Date(
      config.clock().getTime() + IMAGE_JOB_LIFETIME_MS,
    ).toISOString(),
    actorId: actor.userId,
    purpose: 'story-illustration',
    storyId: input.storyId,
  });
  if (opened.status === 'denied') {
    throw new Refused(refusalOf(opened.reason));
  }
  if (opened.status !== 'opened') {
    throw new Error(`unexpected operation outcome: ${opened.status}`);
  }
  const jobId = await openImageJob(tx, {
    operationId: opened.operationId,
    consumer: ILLUSTRATION_CONSUMER,
    subject: illustrationId,
    route: await storyMode(tx, input.storyId),
    now: config.clock(),
  });
  await tx.insert(storyIllustration).values({
    id: illustrationId,
    storyId: input.storyId,
    passageNumber: input.passage,
    actorId: actor.userId,
    jobId,
  });
  return { illustrationId, jobId };
}

/** SP-208 to SP-212 inside the finance transaction. */
async function admit(
  funded: Funded,
  input: RequestIllustrationInput,
): Promise<IllustrationRequested & { readonly jobId: string }> {
  const { tx, config } = funded;
  const accountId = await authorize(funded, input);
  const [existing] = await tx
    .select({ id: storyIllustration.id, jobId: storyIllustration.jobId })
    .from(storyIllustration)
    .where(liveOf(input.storyId, input.passage));
  if (existing !== undefined) {
    return {
      illustrationId: existing.id,
      jobId: existing.jobId,
      replayed: true,
    };
  }
  const generator =
    config.illustrations?.generators[await storyMode(tx, input.storyId)];
  if (generator === undefined) {
    throw new Refused(refuse('writing_unavailable'));
  }
  const quote = imageJobQuote(generator);
  if (BigInt(input.maximum) !== quote) {
    throw new Refused({ refused: 'maximum_changed', maximum: String(quote) });
  }
  const opened = await open(funded, input, accountId, generator);
  return { ...opened, replayed: false };
}

const liveOf = (storyId: string, passage: number) =>
  and(
    eq(storyIllustration.storyId, storyId),
    eq(storyIllustration.passageNumber, passage),
    ne(storyIllustration.state, 'failed'),
  );

export async function requestIllustration(
  config: StoryPlayConfig,
  actor: Actor,
  raw: unknown,
): Promise<Result<IllustrationRequested>> {
  const parsed = requestIllustrationInputSchema.safeParse(raw);
  if (!parsed.success) {
    return refuse('invalid_input');
  }
  const input = parsed.data;
  const spending = new SpendingService(config.db, usageOf(config));
  const outcome = await spending.inTransaction(({ tx, financeLock }) =>
    admit({ tx, fin: financeLock, config, actor }, input),
  );
  if ('refused' in outcome) {
    return outcome;
  }
  const { jobId, ...requested } = outcome;
  if (outcome.replayed) {
    return requested;
  }
  // A start lost after the commit is not a refusal; the illustration stays pending (SP-212).
  try {
    await config.illustrations?.startIllustration({
      illustrationId: outcome.illustrationId,
      jobId,
    });
  } catch (error) {
    console.error(
      `story play: illustration ${outcome.illustrationId} was not started`,
      error,
    );
  }
  try {
    await config.notify(input.storyId);
  } catch (error) {
    console.error(
      `story play: story ${input.storyId} was not announced`,
      error,
    );
  }
  return requested;
}
