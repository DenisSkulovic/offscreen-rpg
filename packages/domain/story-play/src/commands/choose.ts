import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { readCaptureForAdmission } from '@offscreen/stories';
import { storyChoice, storyStep } from '../db/tables/progression.js';
import { chooseInputSchema, type ChooseInput } from '../schemas/shapes.js';
import {
  admitAttempt,
  requireAdmissible,
  requireModeOffered,
  type Funded,
} from './admit.js';
import { choiceRefusal, repeatedChoice } from './choose-decision.js';
import { afterCommit, runFunded } from './run.js';
import { latestPassage, lockAndAuthorize, storyMode } from './story.js';
import {
  Refused,
  captureOf,
  refuse,
  type Actor,
  type Result,
  type StoryPlayConfig,
} from './shared.js';

export interface Chosen {
  readonly stepId: string;
  readonly replayed: boolean;
}

/** What the body returns: the attempt only when one was admitted. */
type Admitted = Chosen & { readonly attemptId?: string };

/** SP-22, SP-23: the replay first, then out of date, not offered, already chosen. */
async function identify(
  funded: Funded,
  input: ChooseInput,
): Promise<Admitted | undefined> {
  const { tx } = funded;
  const [made] = await tx
    .select()
    .from(storyChoice)
    .where(
      and(
        eq(storyChoice.storyId, input.storyId),
        eq(storyChoice.passage, input.passage),
      ),
    );
  const repeated = repeatedChoice(input, made);
  if (repeated !== undefined) {
    return { stepId: repeated, replayed: true };
  }
  const current = await latestPassage(tx, input.storyId);
  const refusal = choiceRefusal(input, current, made);
  if (refusal !== undefined) {
    throw new Refused(refusal);
  }
  return undefined;
}

/** Steps 3 to 6 of a new continuation. */
async function admitContinuation(
  funded: Funded,
  input: ChooseInput,
): Promise<Admitted> {
  const { tx, config, actor } = funded;
  const { storyId } = input;
  const mode = await storyMode(tx, storyId);
  requireModeOffered(config, mode);
  const cap = requireAdmissible(config, {
    kind: 'continuation',
    mode,
    maximum: input.maximum,
  });
  const capture = await readCaptureForAdmission(tx, storyId);
  const stepId = randomUUID();
  await tx.insert(storyStep).values({
    id: stepId,
    storyId,
    base: input.passage,
    kind: 'continuation',
    configurationRevision: capture.configurationRevision,
    capture: captureOf(capture),
  });
  await tx.insert(storyChoice).values({
    storyId,
    passage: input.passage,
    option: input.option,
    actorId: actor.userId,
    stepId,
  });
  const attemptId = await admitAttempt(funded, {
    stepId,
    storyId,
    number: 1,
    kind: 'continuation',
    mode,
    cap,
  });
  return { stepId, replayed: false, attemptId };
}

export async function choose(
  config: StoryPlayConfig,
  actor: Actor,
  raw: unknown,
): Promise<Result<Chosen>> {
  const parsed = chooseInputSchema.safeParse(raw);
  if (!parsed.success) {
    return refuse('invalid_input');
  }
  const input = parsed.data;
  const outcome = await runFunded(config, async (tx, fin) => {
    await lockAndAuthorize(tx, actor, input.storyId);
    const funded = { tx, fin, config, actor };
    const replay = await identify(funded, input);
    return replay ?? (await admitContinuation(funded, input));
  });
  if ('refused' in outcome) {
    return outcome;
  }
  const { attemptId, ...chosen } = outcome;
  if (attemptId !== undefined) {
    await afterCommit(config, input.storyId, attemptId);
  }
  return chosen;
}
