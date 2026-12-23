import { randomUUID } from 'node:crypto';
import { and, eq, ne } from 'drizzle-orm';
import type { ImageGenerator } from '@offscreen/images';
import {
  IMAGE_JOB_LIFETIME_MS,
  imageJobAllocation,
  imageJobQuote,
  type ModelExecutionServices,
} from '@offscreen/model-execution';
import { ILLUSTRATION_CONSUMER } from './hooks.js';
import { scopeErased } from '@offscreen/text-versioning/store';
import { storyIllustration } from '../db/tables/illustrations.js';
import { storyPassage } from '../db/tables/progression.js';
import {
  requestIllustrationInputSchema,
  type RequestIllustrationInput,
} from '../schemas/shapes.js';
import type {
  FundedTransaction,
  SpendingService,
} from '../spending/spending.service.js';
import { spendingRefusal } from '../spending/spending.rules.js';
import { lockAndAuthorize, storyMode } from '../commands/story.js';
import { Refused } from '../story-play.errors.js';
import type { Actor, Refusal, Result } from '../story-play.types.js';
import type { StoryPlayConfig } from '../story-play-config.types.js';

type ImageJobs = ModelExecutionServices['imageJobs'];

/** Who asks, and what for. */
interface Asked<T> {
  readonly actor: Actor;
  readonly input: T;
}

export interface IllustrationRequested {
  readonly illustrationId: string;
  /** True when the passage already had a live illustration and nothing was opened. */
  readonly replayed: boolean;
}

/** SP-208: the payer, then play authority, a live story and a published passage; anything else is `not_found`. */
async function authorize(
  { tx, financeLock }: FundedTransaction,
  config: StoryPlayConfig,
  actor: Actor,
  input: RequestIllustrationInput,
): Promise<string> {
  const { storyId, passage } = input;
  const payer = await config.usage.accounts.lockPayer(
    tx,
    financeLock,
    actor.userId,
  );
  if (payer.status === 'denied') {
    throw new Refused(refusalOf(payer.reason));
  }
  await lockAndAuthorize(tx, actor, storyId);
  if (await scopeErased(tx, storyId)) {
    throw new Refused({ refused: 'not_found' });
  }
  const [published] = await tx
    .select({ number: storyPassage.number })
    .from(storyPassage)
    .where(
      and(eq(storyPassage.storyId, storyId), eq(storyPassage.number, passage)),
    );
  if (published === undefined) {
    throw new Refused({ refused: 'not_found' });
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

/** The illustration to open: of which passage, who pays and what makes it. */
type NewIllustration = Pick<RequestIllustrationInput, 'storyId' | 'passage'> & {
  readonly actor: Actor;
  readonly accountId: string;
  readonly generator: ImageGenerator;
};

/** SP-212: the one funded operation and the illustration record, in the finance transaction. */
async function open(
  { tx, financeLock }: FundedTransaction,
  imageJobs: ImageJobs,
  config: StoryPlayConfig,
  { actor, accountId, generator, ...input }: NewIllustration,
): Promise<{ illustrationId: string; jobId: string }> {
  const illustrationId = randomUUID();
  const opened = await config.usage.operations.openOperation(tx, financeLock, {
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
  const jobId = await imageJobs.open(tx, {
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
  funding: FundedTransaction,
  imageJobs: ImageJobs,
  config: StoryPlayConfig,
  { actor, input }: Asked<RequestIllustrationInput>,
): Promise<IllustrationRequested & { readonly jobId: string }> {
  const { tx } = funding;
  const accountId = await authorize(funding, config, actor, input);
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
    throw new Refused({ refused: 'writing_unavailable' });
  }
  const quote = imageJobQuote(generator);
  if (BigInt(input.maximum) !== quote) {
    throw new Refused({ refused: 'maximum_changed', maximum: String(quote) });
  }
  const opened = await open(funding, imageJobs, config, {
    actor,
    storyId: input.storyId,
    passage: input.passage,
    accountId,
    generator,
  });
  return { ...opened, replayed: false };
}

const liveOf = (storyId: string, passage: number) =>
  and(
    eq(storyIllustration.storyId, storyId),
    eq(storyIllustration.passageNumber, passage),
    ne(storyIllustration.state, 'failed'),
  );

export async function requestIllustration(
  spending: SpendingService,
  imageJobs: ImageJobs,
  config: StoryPlayConfig,
  { actor, input: raw }: Asked<unknown>,
): Promise<Result<IllustrationRequested>> {
  const parsed = requestIllustrationInputSchema.safeParse(raw);
  if (!parsed.success) {
    return { refused: 'invalid_input' };
  }
  const input = parsed.data;
  const outcome = await spending.inTransaction((funding) =>
    admit(funding, imageJobs, config, { actor, input }),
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
