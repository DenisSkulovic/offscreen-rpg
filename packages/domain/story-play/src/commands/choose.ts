import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { readCaptureForAdmission } from '@offscreen/stories';
import { storyChoice, storyStep } from '../db/tables/progression.js';
import { chooseInputSchema, type ChooseInput } from '../schemas/shapes.js';
import { choiceRefusal, repeatedChoice } from './choose-decision.js';
import { latestPassage, lockAndAuthorize, storyMode } from './story.js';
import { Refused } from '../story-play.errors.js';
import { toStepCapture } from '../admitting-an-attempt/step-capture.mapper.js';
import { refuse } from '../refusal.mapper.js';
import type { Actor, Result } from '../story-play.types.js';
import type { StoryPlayServices } from '../story-play.module.js';
import type { FundedTransaction } from '../spending/spending.service.js';
import type { AttemptAdmissionService } from '../admitting-an-attempt/attempt-admission.service.js';
import type { Tx } from '@offscreen/db';

export interface Chosen {
  readonly stepId: string;
  readonly replayed: boolean;
}

/** What the body returns: the attempt only when one was admitted. */
type Admitted = Chosen & { readonly attemptId?: string };

/** SP-22, SP-23: the replay first, then out of date, not offered, already chosen. */
async function identify(
  tx: Tx,
  input: ChooseInput,
): Promise<Admitted | undefined> {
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
  attempts: AttemptAdmissionService,
  funding: FundedTransaction,
  actor: Actor,
  input: ChooseInput,
): Promise<Admitted> {
  const { tx } = funding;
  const { storyId } = input;
  const mode = await storyMode(tx, storyId);
  attempts.requireAdmissible({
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
    capture: toStepCapture(capture),
  });
  await tx.insert(storyChoice).values({
    storyId,
    passage: input.passage,
    option: input.option,
    actorId: actor.userId,
    stepId,
  });
  const attemptId = await attempts.admit(funding, actor, {
    stepId,
    storyId,
    number: 1,
    kind: 'continuation',
    mode,
  });
  return { stepId, replayed: false, attemptId };
}

export async function choose(
  { spending, attempts, launcher }: StoryPlayServices,
  actor: Actor,
  raw: unknown,
): Promise<Result<Chosen>> {
  const parsed = chooseInputSchema.safeParse(raw);
  if (!parsed.success) {
    return refuse('invalid_input');
  }
  const input = parsed.data;
  const outcome = await spending.inTransaction(async (funding) => {
    await lockAndAuthorize(funding.tx, actor, input.storyId);
    const replay = await identify(funding.tx, input);
    return replay ?? (await admitContinuation(attempts, funding, actor, input));
  });
  if ('refused' in outcome) {
    return outcome;
  }
  const { attemptId, ...chosen } = outcome;
  if (attemptId !== undefined) {
    await launcher.launch(input.storyId, attemptId);
  }
  return chosen;
}
