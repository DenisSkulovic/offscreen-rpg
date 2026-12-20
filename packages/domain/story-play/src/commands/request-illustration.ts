import { randomUUID } from 'node:crypto';
import { and, eq, ne } from 'drizzle-orm';
import { lockPayer, openOperation } from '@offscreen/usage/composition';
import type { ImageGenerator } from '@offscreen/images';
import { storyIllustration } from '../db/tables/illustrations.js';
import { storyPassage } from '../db/tables/progression.js';
import {
  ILLUSTRATION_DEADLINE_MS,
  illustrationQuote,
} from '../illustration.js';
import {
  requestIllustrationInputSchema,
  type RequestIllustrationInput,
} from '../schemas/shapes.js';
import { StoryErased, assertStoryLive } from '../text.js';
import { USAGE_REFUSALS, type Funded } from './admit.js';
import { runFunded } from './run.js';
import { lockAndAuthorize, storyMode } from './story.js';
import {
  Refused,
  refuse,
  type Actor,
  type Result,
  type StoryPlayConfig,
} from './shared.js';

export interface IllustrationRequested {
  readonly illustrationId: string;
  /** True when the passage already had a live illustration and nothing was opened. */
  readonly replayed: boolean;
}

/** SP-206: the payer, then play authority, a live story and a published passage; anything else is `not_found`. */
async function authorize(
  funded: Funded,
  input: RequestIllustrationInput,
): Promise<string> {
  const { tx, fin, actor } = funded;
  const { storyId, passage } = input;
  const payer = await lockPayer(tx, fin, actor.userId);
  if (payer.status === 'denied') {
    throw new Refused(refuse(refusalOf(payer.reason)));
  }
  await lockAndAuthorize(tx, actor, storyId);
  try {
    await assertStoryLive(tx, storyId);
  } catch (error) {
    throw error instanceof StoryErased
      ? new Refused(refuse('not_found'))
      : error;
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

/** SP-36, SP-37: Usage's reason as the participant's refusal; any other reason is a defect. */
function refusalOf(reason: string) {
  const code = USAGE_REFUSALS.get(reason);
  if (code === undefined) {
    throw new Error(`Usage refused: ${reason}`);
  }
  return code;
}

/** SP-210: the one funded operation and the illustration record, in the finance transaction. */
async function open(
  funded: Funded,
  input: RequestIllustrationInput,
  accountId: string,
  generator: ImageGenerator,
): Promise<string> {
  const { tx, fin, config, actor } = funded;
  const illustrationId = randomUUID();
  const opened = await openOperation(tx, fin, {
    taskKey: `story-play:illustration:${illustrationId}`,
    mode: await storyMode(tx, input.storyId),
    accountId,
    allocations: [
      {
        source: 'image',
        provider: generator.supplier,
        item: generator.model,
        maxMicrousd: illustrationQuote(generator),
      },
    ],
    maxAttempts: 1,
    // As for a step (SP-110): the operation outlives a late start by the job's deadline.
    deadline: new Date(
      config.clock().getTime() + 2 * ILLUSTRATION_DEADLINE_MS,
    ).toISOString(),
    actorId: actor.userId,
    purpose: 'story-illustration',
    storyId: input.storyId,
  });
  if (opened.status === 'denied') {
    throw new Refused(refuse(refusalOf(opened.reason)));
  }
  if (opened.status !== 'opened') {
    throw new Error(`unexpected operation outcome: ${opened.status}`);
  }
  await tx.insert(storyIllustration).values({
    id: illustrationId,
    storyId: input.storyId,
    passageNumber: input.passage,
    actorId: actor.userId,
    operationId: opened.operationId,
  });
  return illustrationId;
}

/** SP-206 to SP-210 inside the finance transaction. */
async function admit(
  funded: Funded,
  input: RequestIllustrationInput,
): Promise<IllustrationRequested> {
  const { tx, config } = funded;
  const accountId = await authorize(funded, input);
  const [existing] = await tx
    .select({ id: storyIllustration.id })
    .from(storyIllustration)
    .where(liveOf(input.storyId, input.passage));
  if (existing !== undefined) {
    return { illustrationId: existing.id, replayed: true };
  }
  const generator =
    config.illustrations?.generators[await storyMode(tx, input.storyId)];
  if (generator === undefined) {
    throw new Refused(refuse('writing_unavailable'));
  }
  const quote = illustrationQuote(generator);
  if (BigInt(input.maximum) !== quote) {
    throw new Refused({ refused: 'maximum_changed', maximum: String(quote) });
  }
  const illustrationId = await open(funded, input, accountId, generator);
  return { illustrationId, replayed: false };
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
  const outcome = await runFunded(config, (tx, fin) =>
    admit({ tx, fin, config, actor }, input),
  );
  if ('refused' in outcome || outcome.replayed) {
    return outcome;
  }
  // A start lost after the commit is not a refusal; the illustration stays pending (SP-210).
  try {
    await config.illustrations?.startIllustration(outcome.illustrationId);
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
  return outcome;
}
